import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listElements, buildEditedScreen } from '../src/edit/ElementEdit.js'

/**
 * get_screen_elements and edit_elements: the elements of a screen read and
 * edited in place (src/edit), without the importer.
 */
function makeModel () {
  const w = (id, type, x, y, ww, h, extra = {}) => Object.assign({ id, name: type, type, x, y, w: ww, h, z: 1, props: {}, style: {} }, extra)
  return {
    id: 'app1',
    name: 'Shop',
    lastUUID: 20000,
    screens: {
      s10000_1: { id: 's10000_1', name: 'Home', x: 1000, y: 500, w: 800, h: 900, min: { w: 800, h: 900 }, props: { start: true }, style: { background: '#fff' }, children: ['w10001_1', 'w10002_1', 'w10003_1', 'w10004_1', 'w10005_1', 'w10006_1'] },
      s10010_1: { id: 's10010_1', name: 'Cart', x: 2000, y: 500, w: 800, h: 600, props: {}, style: {}, children: ['w10011_1'] }
    },
    widgets: {
      w10001_1: w('w10001_1', 'Box', 1000, 500, 800, 60, { name: 'Topbar', style: { background: '#111' } }),
      w10002_1: w('w10002_1', 'Label', 1020, 520, 100, 20, { props: { label: 'Shop' }, style: { color: '#fff', fontSize: 16 }, designtokens: { style: { color: 'dt1' } } }),
      w10003_1: w('w10003_1', 'Box', 1020, 800, 400, 200, { name: 'Card' }),
      w10004_1: w('w10004_1', 'Label', 1040, 820, 200, 20, { props: { label: 'Total' } }),
      w10005_1: w('w10005_1', 'Button', 1040, 940, 120, 40, { props: { label: 'Go to cart' } }),
      w10006_1: w('w10006_1', 'FlexContainer', 1500, 800, 200, 100, { props: { children: ['w10004_1'] } }),
      w10011_1: w('w10011_1', 'Label', 2020, 520, 100, 20, { props: { label: 'Back' } })
    },
    groups: {
      g10020_1: { id: 'g10020_1', name: 'Card', children: ['w10003_1', 'w10004_1', 'w10005_1'], groups: [] },
      g10021_1: { id: 'g10021_1', name: 'Cart things', children: ['w10011_1'], groups: [] }
    },
    lines: {
      l10030_1: { id: 'l10030_1', from: 'w10005_1', to: 's10010_1', points: [], event: 'click' },
      l10031_1: { id: 'l10031_1', from: 'w10011_1', to: 's10000_1', points: [], event: 'click' }
    },
    designtokens: { dt1: { id: 'dt1', type: 'color', value: '#fff' } }
  }
}

const home = (model) => model.screens.s10000_1
const byText = (fragment, text) => Object.values(fragment.widgets).find(w => w.props && w.props.label === text)
const byName = (fragment, name) => Object.values(fragment.widgets).find(w => w.name === name)

test('listElements() nests the elements by what contains what, relative to the screen', () => {
  const model = makeModel()
  const { lines, total } = listElements(model, home(model))
  assert.equal(total, 6)
  assert.deepEqual(lines, [
    'w10001_1 Box [Topbar] x=0 y=0 w=800 h=60',
    '  w10002_1 Label "Shop" x=20 y=20 w=100 h=20',
    'w10003_1 Box [Card] x=20 y=300 w=400 h=200',
    '  w10004_1 Label "Total" x=40 y=320 w=200 h=20',
    '  w10005_1 Button "Go to cart" x=40 y=440 w=120 h=40',
    'w10006_1 FlexContainer x=500 y=300 w=200 h=100'
  ])
})

test('listElements() narrows by element, area and text, and shows styles', () => {
  const model = makeModel()
  const screen = home(model)
  assert.equal(listElements(model, screen, { inside: 'w10003_1' }).lines.length, 3)
  assert.deepEqual(listElements(model, screen, { area: { x: 0, y: 0, w: 800, h: 100 } }).lines.map(l => l.trim().split(' ')[0]), ['w10001_1', 'w10002_1'])
  assert.deepEqual(listElements(model, screen, { text: 'cart' }).lines, ['w10005_1 Button "Go to cart" x=40 y=440 w=120 h=40'])
  assert.match(listElements(model, screen, { text: 'shop', styles: true }).lines[0], /\{color:#fff fontSize:16\}$/)
  assert.throws(() => listElements(model, screen, { inside: 'w10011_1' }), /No element/)
})

test('a move takes what is inside along, an area moves everything in it, the screen gets shorter', () => {
  const model = makeModel()
  const before = JSON.stringify(model)
  const { fragment, screenId, oldScreenId, report } = buildEditedScreen(model, home(model), [
    { op: 'move', area: { x: 0, y: 300, w: 800, h: 600 }, dy: -200 },
    { op: 'move', ids: ['w10003_1'], dx: 10 },
    { op: 'screen', h: 700 }
  ])
  // the model is the one of the server, it does not change
  assert.equal(JSON.stringify(model), before)
  assert.equal(oldScreenId, 's10000_1')
  const screen = fragment.screens[screenId]
  assert.notEqual(screenId, 's10000_1')
  assert.equal(screen.h, 700)
  assert.equal(screen.min.h, 700)
  assert.equal(screen.props.start, true)
  assert.equal(screen.children.length, 6)
  assert.deepEqual([byName(fragment, 'Card').x, byName(fragment, 'Card').y], [1030, 600])
  assert.deepEqual([byText(fragment, 'Total').x, byText(fragment, 'Total').y], [1050, 620])
  assert.deepEqual([byName(fragment, 'FlexContainer').x, byName(fragment, 'FlexContainer').y], [1500, 600])
  assert.equal(byName(fragment, 'Topbar').y, 500)
  assert.equal(report.length, 3)
  assert.match(report[0], /moved 4 elements by 0, -200/)
})

test('the copy has new ids everywhere: children, groups, links and references', () => {
  const model = makeModel()
  const { fragment, screenId, ids } = buildEditedScreen(model, home(model), [{ op: 'set', ids: ['w10002_1'], text: 'Store' }])
  const screen = fragment.screens[screenId]
  Object.keys(fragment.widgets).forEach(id => assert.ok(!model.widgets[id], id))
  assert.deepEqual(screen.children, ['w10001_1', 'w10002_1', 'w10003_1', 'w10004_1', 'w10005_1', 'w10006_1'].map(id => ids[id]))
  // the group of the screen, not the one of the other screen
  const groups = Object.values(fragment.groups)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].name, 'Card')
  assert.deepEqual(groups[0].children, [ids.w10003_1, ids.w10004_1, ids.w10005_1])
  // the link that starts on the screen; the one to it is redirected by the delete
  const lines = Object.values(fragment.lines)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].from, ids.w10005_1)
  assert.equal(lines[0].to, 's10010_1')
  assert.notEqual(lines[0].id, 'l10030_1')
  // a reference inside a widget
  assert.deepEqual(byName(fragment, 'FlexContainer').props.children, [ids.w10004_1])
  assert.ok(fragment.lastUUID > 20000)
  assert.equal(byText(fragment, 'Store').style.color, '#fff')
})

test('set changes the box, the text and the style, and frees the token of a new value', () => {
  const model = makeModel()
  const { fragment } = buildEditedScreen(model, home(model), [
    { op: 'set', ids: ['w10002_1'], style: { color: '#f00', bogus: 1 }, w: 150 },
    { op: 'set', ids: ['w10003_1'], x: 100, y: 100 }
  ])
  const label = byText(fragment, 'Shop')
  assert.equal(label.style.color, '#f00')
  assert.equal(label.style.fontSize, 16)
  assert.equal(label.style.bogus, undefined)
  assert.deepEqual(label.designtokens.style, {})
  assert.equal(label.w, 150)
  // the card to 100,100 of the screen, its texts with it
  assert.deepEqual([byName(fragment, 'Card').x, byName(fragment, 'Card').y], [1100, 600])
  assert.deepEqual([byText(fragment, 'Total').x, byText(fragment, 'Total').y], [1120, 620])
})

test('delete takes the contents, the links and the empty group', () => {
  const model = makeModel()
  const { fragment, screenId } = buildEditedScreen(model, home(model), [{ op: 'delete', ids: ['w10003_1'] }])
  assert.equal(fragment.screens[screenId].children.length, 3)
  assert.equal(byText(fragment, 'Total'), undefined)
  assert.deepEqual(fragment.groups, {})
  assert.deepEqual(fragment.lines, {})
  // only the element itself
  const only = buildEditedScreen(model, home(model), [{ op: 'delete', ids: ['w10003_1'], contents: false }])
  assert.equal(only.fragment.screens[only.screenId].children.length, 5)
  assert.equal(Object.values(only.fragment.groups)[0].children.length, 2)
})

test('an edit that selects nothing or is not understood fails as a whole', () => {
  const model = makeModel()
  const screen = home(model)
  assert.throws(() => buildEditedScreen(model, screen, []), /No edits/)
  assert.throws(() => buildEditedScreen(model, screen, [{ op: 'move', ids: ['w10011_1'], dx: 1 }]), /No element w10011_1/)
  assert.throws(() => buildEditedScreen(model, screen, [{ op: 'move', area: { x: 0, y: 2000, w: 10, h: 10 }, dx: 1 }]), /selects no element/)
  assert.throws(() => buildEditedScreen(model, screen, [{ op: 'move', ids: ['w10001_1'] }]), /needs dx or dy/)
  assert.throws(() => buildEditedScreen(model, screen, [{ op: 'paint', ids: ['w10001_1'] }]), /Unknown op/)
  assert.throws(() => buildEditedScreen(model, screen, [{ op: 'delete', ids: ['w10003_1'] }, { op: 'move', ids: ['w10004_1'], dx: 1 }]), /deleted by an earlier edit/)
})
