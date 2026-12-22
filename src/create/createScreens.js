import path from 'path'
import { ApiError } from '../QuxClient.js'
import { prepareHTML, toFileName } from './html.js'
import { buildFragment } from './ScreenImport.js'
import { findScreen } from '../handoff/DesignHandoff.js'

export const MAX_SCREENS = 10

const MAX_HTML = 500 * 1024

const IMAGE_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg'
}

/**
 * Adds screens made of HTML to an app: each screen is laid out by the
 * importer of the editor (Renderer), the images it uses are uploaded, and
 * all screens are added in one request (ScreenImport, AIRest.addScreens).
 * A screen the importer cannot parse is reported, the others are added.
 *
 * @param {{client: QuxClient, renderer: Renderer, app: string,
 *   screens: Array<{name: string, html: string, height?: number}>,
 *   images?: Array<{name: string, data: string, mimeType?: string}>}} options
 */
export async function createScreens ({ client, renderer, app: appRef, screens, images = [] }) {
  return importScreens({ client, renderer, appRef, screens, images })
}

/**
 * Replaces screens of an app with new HTML: the new screen takes the place,
 * the name and the start flag of the old one, the links of other screens
 * to the old one go to it, then the old one is deleted. A screen that
 * could not be imported stays as it was.
 *
 * @param {{screens: Array<{screen: string, html: string, name?: string, height?: number}>}} options
 */
export async function updateScreens ({ client, renderer, app: appRef, screens, images = [] }) {
  const res = await importScreens({ client, renderer, appRef, screens, images, replace: true })
  const redirect = {}
  res.screens.forEach(s => {
    if (s.replaces) {
      redirect[s.replaces] = s.id
    }
  })
  const old = Object.keys(redirect)
  if (old.length) {
    await client.deleteScreens(res.app.id, old, redirect)
  }
  return res
}

/**
 * Deletes screens of an app by id or name, with their widgets and links.
 */
export async function deleteScreens ({ client, app: appRef, screens }) {
  if (!screens || screens.length === 0) {
    throw new ApiError(400, 'No screens, give the id or the name of each screen to delete')
  }
  const ref = await client.resolveApp(appRef)
  const model = await client.getApp(ref.id)
  const found = screens.map(s => resolveScreen(model, s))
  const ids = [...new Set(found.map(s => s.id))]
  const res = await client.deleteScreens(model.id, ids)
  return { app: model, screens: ids.map(id => model.screens[id]), widgets: res && res.widgets, lines: res && res.lines }
}

function resolveScreen (model, ref) {
  const screen = findScreen(model, ref)
  if (!screen) {
    const names = Object.values(model.screens || {}).map(s => `"${s.name}" (${s.id})`).join(', ')
    throw new ApiError(404, `No screen "${ref}" in "${model.name}". The screens are: ${names || 'none'}`)
  }
  return screen
}

async function importScreens ({ client, renderer, appRef, screens, images = [], replace = false }) {
  if (!screens || screens.length === 0) {
    throw new ApiError(400, 'No screens, add at least one with a name and its html')
  }
  if (screens.length > MAX_SCREENS) {
    throw new ApiError(400, `At most ${MAX_SCREENS} screens per call, send the others in another call`)
  }
  screens.forEach(s => {
    if (!s.html || s.html.length > MAX_HTML) {
      throw new ApiError(400, `The HTML of "${s.name}" is empty or bigger than ${MAX_HTML / 1024} KB`)
    }
  })
  const files = toFiles(images)

  const ref = await client.resolveApp(appRef)
  const model = await client.getApp(ref.id)
  const size = model.screenSize || { w: 375, h: 667 }
  // update_screens: the screen each one replaces, found before anything is rendered
  const targets = replace ? screens.map(s => resolveScreen(model, s.screen)) : []
  if (replace && new Set(targets.map(t => t.id)).size !== targets.length) {
    throw new ApiError(400, 'Each screen can be updated once per call')
  }

  const results = await Promise.allSettled(screens.map(async (screen, i) => {
    const { html, links } = prepareHTML(screen.html)
    const app = await renderer.parse(html, size.w, screen.height || (replace ? targets[i].h : size.h), {
      files,
      customFonts: model.fonts,
      lastUUID: Number(model.lastUUID) || 10000
    })
    return { name: screen.name || (replace ? targets[i].name : 'Screen'), app, links }
  }))
  const parsed = []
  const failed = []
  const replaced = []
  results.forEach((r, i) => {
    const label = screens[i].name || (replace ? targets[i].name : `#${i + 1}`)
    if (r.status === 'fulfilled') {
      parsed.push(r.value)
      replaced.push(replace ? Object.assign({}, targets[i], screens[i].name ? { name: screens[i].name } : {}) : null)
    } else {
      failed.push(`"${label}" could not be imported${replace ? ' and was left as it was' : ''}: ${r.reason && r.reason.message}`)
    }
  })
  if (parsed.length === 0) {
    throw new ApiError(400, failed.join('\n'))
  }

  const uploaded = await uploadUsedImages(client, model.id, parsed, files)
  const { fragment, screens: created, warnings, notes } = buildFragment(model, parsed, { images: uploaded, replace: replaced })
  await client.addScreens(model.id, fragment)
  return {
    app: model,
    screens: created,
    warnings: failed.concat(warnings),
    notes: notes || [],
    tokens: Object.values(fragment.designtokens),
    images: uploaded.size
  }
}

/**
 * The images of the call by name, decoded.
 */
function toFiles (images) {
  const files = new Map()
  ;(images || []).forEach(image => {
    if (!image || !image.name || !image.data) {
      throw new ApiError(400, 'An image needs a name and its data (base64)')
    }
    const data = Buffer.from(String(image.data).replace(/^data:[^,]*,/, ''), 'base64')
    const mimeType = image.mimeType || guessType(image.name)
    if (!IMAGE_TYPES[mimeType]) {
      throw new ApiError(400, `The image ${image.name} is ${mimeType || 'of an unknown type'}, use PNG, JPEG, GIF, WEBP or SVG`)
    }
    files.set(image.name, { data, mimeType })
  })
  return files
}

/**
 * Only the images a screen shows are uploaded, once each.
 */
async function uploadUsedImages (client, appId, parsed, files) {
  const used = new Set()
  parsed.forEach(({ app }) => {
    Object.values(app.widgets || {}).forEach(w => {
      const name = w.style ? toFileName(w.style.externalImageURL) : null
      if (name && files.has(name)) {
        used.add(name)
      }
    })
  })
  const uploaded = new Map()
  for (const name of used) {
    const file = files.get(name)
    const upload = await client.uploadImage(appId, { name: withExtension(name, file.mimeType), data: file.data, mimeType: file.mimeType })
    uploaded.set(name, { url: upload.url, w: upload.width, h: upload.height })
  }
  return uploaded
}

function guessType (name) {
  const ext = path.extname(String(name)).toLowerCase()
  return Object.keys(IMAGE_TYPES).find(type => IMAGE_TYPES[type] === ext || (ext === '.jpeg' && type === 'image/jpeg'))
}

/**
 * The backend takes an image by the extension of its name.
 */
function withExtension (name, mimeType) {
  const base = path.basename(String(name))
  return guessType(base) === mimeType ? base : base + IMAGE_TYPES[mimeType]
}
