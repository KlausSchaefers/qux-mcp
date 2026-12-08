/**
 * The elements of a screen read and edited one by one, the way a coding
 * agent reads and edits lines of a file: get_screen_elements lists them with
 * their id, box, text and style, edit_elements moves, resizes, restyles,
 * renames and deletes them by id or by area. Nothing is redrawn and nothing
 * else changes: the elements keep their type, style, tokens, groups and links.
 *
 * update_screens replaces a screen with new HTML. That is right for a new
 * design, and wrong for "move this block up 200px": every element is made
 * again from the HTML, and what the HTML does not say (groups, tokens,
 * outgoing links) is lost.
 *
 * The API takes new items only (AIRest.addScreens, the ids must not exist),
 * so an edit is written as a copy of the screen with the edits applied and
 * new ids, and the old screen is deleted with its links redirected to the
 * copy (the same two calls as update_screens). The ids of get_screen_elements
 * are therefore good for one edit_elements call: it returns the new screen id.
 */

// tolerance of positions, in px
const NEAR = 2

export const MAX_EDITS = 100
export const MAX_LISTED = 400

const STYLE_KEYS = [
  'background', 'color', 'opacity',
  'fontSize', 'fontWeight', 'fontFamily', 'lineHeight', 'letterSpacing', 'textAlign', 'verticalAlign', 'textDecoration',
  'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius',
  'borderTopWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderRightWidth',
  'borderTopColor', 'borderBottomColor', 'borderLeftColor', 'borderRightColor',
  'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'boxShadow'
]

/**
 * The elements of a screen as lines, the outer ones first and what is inside
 * them indented: id, type, name or text, the box relative to the screen.
 *
 * @param {object} model the app
 * @param {object} screen
 * @param {{inside?: string, area?: {x, y, w, h}, text?: string, styles?: boolean, limit?: number}} [options]
 *   inside: only this element and what is in it; area: only the elements
 *   in the box; text: only the elements whose text or name has it (no
 *   nesting then); styles: with the style of each element
 * @returns {{lines: string[], total: number, listed: number}}
 */
export function listElements (model, screen, options = {}) {
  let widgets = getWidgets(model, screen)
  const total = widgets.length
  if (options.inside) {
    const root = model.widgets[options.inside]
    if (!root || screen.children.indexOf(root.id) < 0) {
      throw new Error(`No element ${options.inside} on "${screen.name}"`)
    }
    widgets = widgets.filter(w => w === root || isInside(w, root))
  }
  if (options.area) {
    const area = toCanvas(options.area, screen)
    widgets = widgets.filter(w => isInside(w, area))
  }
  const limit = Math.min(options.limit || MAX_LISTED, MAX_LISTED)
  const describe = (w) => {
    const text = getText(w)
    const parts = [w.id, w.type]
    if (w.name && w.name !== w.type && w.name !== text) {
      parts.push(`[${w.name}]`)
    }
    if (text) {
      parts.push(JSON.stringify(text.length > 60 ? text.substring(0, 60) + '…' : text))
    }
    parts.push(`x=${Math.round(w.x - screen.x)} y=${Math.round(w.y - screen.y)} w=${Math.round(w.w)} h=${Math.round(w.h)}`)
    if (options.styles) {
      const style = describeStyle(w)
      if (style) {
        parts.push(style)
      }
    }
    return parts.join(' ')
  }
  const lines = []
  if (options.text) {
    const needle = String(options.text).toLowerCase()
    widgets
      .filter(w => (getText(w) + ' ' + (w.name || '')).toLowerCase().includes(needle))
      .sort(byPosition)
      .slice(0, limit)
      .forEach(w => lines.push(describe(w)))
    return { lines, total, listed: lines.length }
  }
  // the smallest element around each one is its parent
  const parents = new Map()
  widgets.forEach(w => {
    const around = widgets.filter(o => o !== w && contains(o, w)).sort((a, b) => a.w * a.h - b.w * b.h)[0]
    parents.set(w, around || null)
  })
  const children = new Map()
  widgets.forEach(w => {
    const parent = parents.get(w)
    if (!children.has(parent)) {
      children.set(parent, [])
    }
    children.get(parent).push(w)
  })
  const add = (w, depth) => {
    if (lines.length >= limit) {
      return
    }
    lines.push('  '.repeat(depth) + describe(w))
    ;(children.get(w) || []).sort(byPosition).forEach(c => add(c, depth + 1))
  }
  ;(children.get(null) || []).sort(byPosition).forEach(w => add(w, 0))
  return { lines, total, listed: lines.length }
}

/**
 * Applies the edits to a copy of the screen and returns it as a fragment
 * for AIRest.addScreens, with new ids. The model is not changed.
 *
 * An edit selects elements by ids or by area ({x, y, w, h} relative to the
 * screen: the elements fully inside it) and has one op:
 *  - move: {dx, dy}, with what is inside each element unless contents is false
 *  - set: {x, y, w, h, text, name, style}; x and y are relative to the screen
 *    and move what is inside along
 *  - delete: with what is inside each element unless contents is false
 * {op: 'screen', h, name} changes the screen itself.
 *
 * @returns {{fragment: object, screenId: string, oldScreenId: string,
 *   report: string[], ids: object}} ids maps the old ids to the new ones
 */
export function buildEditedScreen (model, screen, edits) {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error('No edits')
  }
  if (edits.length > MAX_EDITS) {
    throw new Error(`At most ${MAX_EDITS} edits per call`)
  }
  // a copy of the screen and its widgets to edit, with the old ids
  const copy = {
    screen: clone(screen),
    widgets: {}
  }
  screen.children.forEach(id => {
    if (model.widgets[id]) {
      copy.widgets[id] = clone(model.widgets[id])
    }
  })
  copy.screen.children = screen.children.filter(id => copy.widgets[id])

  const report = []
  edits.forEach((edit, i) => {
    const done = applyEdit(copy, edit)
    report.push(`${i + 1}. ${done}`)
  })

  return Object.assign(toFragment(model, screen, copy), { report })
}

function applyEdit (copy, edit) {
  const screen = copy.screen
  const op = edit && edit.op
  if (op === 'screen') {
    const done = []
    if (isNumber(edit.h) && edit.h >= 10) {
      screen.h = Math.round(edit.h)
      if (screen.min && screen.min.h > screen.h) {
        screen.min.h = screen.h
      }
      done.push(`height ${screen.h}`)
    }
    if (typeof edit.name === 'string' && edit.name.trim()) {
      screen.name = edit.name.trim()
      done.push(`name "${screen.name}"`)
    }
    if (done.length === 0) {
      throw new Error('A screen edit needs h or name')
    }
    return `screen: ${done.join(', ')}`
  }

  const selected = select(copy, edit)
  if (selected.length === 0) {
    throw new Error(`Edit ${JSON.stringify(edit)} selects no element of the screen. The ids are the ones of get_screen_elements of this screen, an area takes the elements fully inside it`)
  }
  const withContents = edit.contents !== false
  const expand = (widgets) => withContents ? unique(widgets.concat(...widgets.map(w => getContents(copy, w)))) : widgets

  if (op === 'move') {
    const dx = isNumber(edit.dx) ? Math.round(edit.dx) : 0
    const dy = isNumber(edit.dy) ? Math.round(edit.dy) : 0
    if (dx === 0 && dy === 0) {
      throw new Error('A move needs dx or dy')
    }
    const moved = expand(selected)
    moved.forEach(w => {
      w.x += dx
      w.y += dy
    })
    return `moved ${moved.length} elements by ${dx}, ${dy}`
  }

  if (op === 'delete') {
    const deleted = expand(selected)
    const ids = new Set(deleted.map(w => w.id))
    deleted.forEach(w => { delete copy.widgets[w.id] })
    screen.children = screen.children.filter(id => !ids.has(id))
    return `deleted ${deleted.length} elements`
  }

  if (op === 'set') {
    const done = []
    selected.forEach(w => {
      const contents = withContents ? getContents(copy, w) : []
      if (isNumber(edit.x) || isNumber(edit.y)) {
        const dx = isNumber(edit.x) ? Math.round(screen.x + edit.x - w.x) : 0
        const dy = isNumber(edit.y) ? Math.round(screen.y + edit.y - w.y) : 0
        ;[w].concat(contents).forEach(c => {
          c.x += dx
          c.y += dy
        })
      }
      if (isNumber(edit.w) && edit.w >= 1) {
        w.w = Math.round(edit.w)
      }
      if (isNumber(edit.h) && edit.h >= 1) {
        w.h = Math.round(edit.h)
      }
      if (typeof edit.text === 'string') {
        w.props = Object.assign({}, w.props, { label: edit.text })
      }
      if (typeof edit.name === 'string' && edit.name.trim()) {
        w.name = edit.name.trim()
      }
      if (edit.style && typeof edit.style === 'object') {
        const style = Object.assign({}, w.style)
        const tokens = w.designtokens && w.designtokens.style ? Object.assign({}, w.designtokens.style) : null
        Object.keys(edit.style).filter(key => STYLE_KEYS.indexOf(key) >= 0).forEach(key => {
          style[key] = edit.style[key]
          // the new value, not the token the old one came from
          if (tokens) {
            delete tokens[key]
          }
        })
        w.style = style
        if (tokens) {
          w.designtokens = Object.assign({}, w.designtokens, { style: tokens })
        }
      }
      w.modified = Date.now()
    })
    ;['x', 'y', 'w', 'h', 'text', 'name', 'style'].forEach(key => {
      if (edit[key] !== undefined) {
        done.push(key)
      }
    })
    if (done.length === 0) {
      throw new Error('A set needs x, y, w, h, text, name or style')
    }
    return `set ${done.join(', ')} of ${selected.length} elements`
  }
  throw new Error(`Unknown op "${op}", use move, set, delete or screen`)
}

function select (copy, edit) {
  const screen = copy.screen
  let widgets = []
  if (Array.isArray(edit.ids)) {
    const missing = edit.ids.filter(id => !copy.widgets[id])
    if (missing.length > 0) {
      throw new Error(`No element ${missing.slice(0, 5).join(', ')} on "${screen.name}" (deleted by an earlier edit of this call, or an id of before the last edit_elements: read the screen again)`)
    }
    widgets = edit.ids.map(id => copy.widgets[id])
  }
  if (edit.area && typeof edit.area === 'object') {
    const area = toCanvas(edit.area, screen)
    const except = new Set(Array.isArray(edit.except) ? edit.except : [])
    widgets = widgets.concat(screen.children.map(id => copy.widgets[id]).filter(w => w && isInside(w, area) && !except.has(w.id)))
  }
  return unique(widgets)
}

/**
 * The elements inside one, by their box: the texts and icons of a card.
 */
function getContents (copy, widget) {
  return copy.screen.children
    .map(id => copy.widgets[id])
    .filter(w => w && w !== widget && contains(widget, w))
}

/**
 * The edited copy with new ids: the screen, its widgets, their groups and
 * the links that start at them. Ids inside the widgets (the children of a
 * container, references) follow.
 */
function toFragment (model, screen, copy) {
  let lastUUID = Number(model.lastUUID) || 10000
  const getUUID = () => lastUUID++ + '_' + Math.round(Math.random() * 100000)
  const ids = {}
  ids[screen.id] = 's' + getUUID()
  copy.screen.children.forEach(id => { ids[id] = 'w' + getUUID() })

  // the groups of the screen: all their members are widgets of it
  const kept = new Set(copy.screen.children)
  const onScreen = new Set(screen.children)
  const groups = Object.values(model.groups || {})
  const groupWidgets = (group, seen = new Set()) => {
    if (!group || seen.has(group.id)) {
      return []
    }
    seen.add(group.id)
    return (group.children || []).concat(...(group.groups || []).map(id => groupWidgets((model.groups || {})[id], seen)))
  }
  const screenGroups = groups.filter(g => {
    const members = groupWidgets(g)
    return members.length > 0 && members.every(id => onScreen.has(id))
  })
  screenGroups.forEach(g => { ids[g.id] = 'g' + getUUID() })

  const fragment = { screens: {}, widgets: {}, groups: {}, lines: {}, designtokens: {} }
  const rename = (item) => JSON.parse(JSON.stringify(item).replace(/"([A-Za-z]+\d+_\d+)"/g, (all, id) => ids[id] ? `"${ids[id]}"` : all))

  const newScreen = rename(copy.screen)
  fragment.screens[newScreen.id] = newScreen
  copy.screen.children.forEach(id => {
    const widget = rename(copy.widgets[id])
    fragment.widgets[widget.id] = widget
  })
  screenGroups.forEach(g => {
    const group = rename(Object.assign({}, g, {
      children: (g.children || []).filter(id => kept.has(id)),
      groups: (g.groups || []).filter(id => ids[id])
    }))
    fragment.groups[group.id] = group
  })
  // a group left without members goes, and so does its place in its parent
  let removed = true
  while (removed) {
    removed = false
    Object.values(fragment.groups).forEach(group => {
      group.groups = group.groups.filter(id => fragment.groups[id])
      if (group.children.length === 0 && group.groups.length === 0) {
        delete fragment.groups[group.id]
        removed = true
      }
    })
  }
  Object.values(model.lines || {}).forEach(line => {
    if (!kept.has(line.from)) {
      return
    }
    const copyLine = rename(line)
    copyLine.id = 'l' + getUUID()
    fragment.lines[copyLine.id] = copyLine
  })
  fragment.lastUUID = lastUUID
  return { fragment, screenId: newScreen.id, oldScreenId: screen.id, ids }
}

/**********************************************************************
 * helpers
 **********************************************************************/

function getWidgets (model, screen) {
  return (screen.children || []).map(id => model.widgets[id]).filter(Boolean)
}

function getText (widget) {
  const label = widget.props && widget.props.label
  return typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : ''
}

function describeStyle (widget) {
  const style = widget.style || {}
  const parts = []
  ;['background', 'color', 'fontSize', 'fontWeight', 'borderTopLeftRadius', 'opacity'].forEach(key => {
    const value = style[key]
    if (value !== undefined && value !== null && typeof value !== 'object' && value !== '' && value !== 'transparent') {
      parts.push(`${key === 'borderTopLeftRadius' ? 'radius' : key}:${value}`)
    }
  })
  return parts.length > 0 ? `{${parts.join(' ')}}` : ''
}

function toCanvas (area, screen) {
  if (![area.x, area.y, area.w, area.h].every(isNumber)) {
    throw new Error('An area needs x, y, w and h, relative to the screen')
  }
  return { x: screen.x + area.x, y: screen.y + area.y, w: area.w, h: area.h }
}

function isInside (w, box) {
  return w.x >= box.x - NEAR && w.y >= box.y - NEAR &&
    w.x + w.w <= box.x + box.w + NEAR && w.y + w.h <= box.y + box.h + NEAR
}

/**
 * a holds b: b is inside it and smaller, or of the same box and above it.
 */
function contains (a, b) {
  if (!isInside(b, a)) {
    return false
  }
  const areaA = a.w * a.h
  const areaB = b.w * b.h
  return areaA > areaB || (areaA === areaB && (a.z || 0) < (b.z || 0))
}

function byPosition (a, b) {
  return (a.y - b.y) || (a.x - b.x)
}

function isNumber (value) {
  return typeof value === 'number' && isFinite(value)
}

function unique (list) {
  return Array.from(new Set(list))
}

function clone (item) {
  return JSON.parse(JSON.stringify(item))
}
