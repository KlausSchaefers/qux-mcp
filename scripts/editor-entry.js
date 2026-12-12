/**
 * The code of the Quant-UX editor this server uses, as it is in the app:
 * the converter of a design to HTML and the design system. scripts/vendor.mjs
 * bundles it into vendor/editor.js. What only agents need is in src/handoff.
 */
export { default as QUX2HTML } from 'ai/QUX2HTML'
export { describeDesignSystem } from 'ai/TokenMapper'
export {
  getDesignSystemTokens, getSuggestedTokens, hasDesignSystem, getRole, isTransparentColor, ROLE_USAGE, TOKEN_TYPES
} from 'core/designtoken/DesignSystem'
// one name per token for the prompt of the editor agent and the HTML of the agents
export { toCSS, toBackgroundCSS, getTokenReferences, designSystemCSS } from 'core/designtoken/TokenCSS'
// the tokens an agent gives to create_app, validated like every import of tokens
export { toDesignTokens } from 'core/designtoken/TokenImport'
// the design system as a W3C design tokens file
export { toDTCG } from 'core/designtoken/DTCG'
export { getElementGroups } from 'core/designtoken/DesignSystemElements'
// links the result of HTML2QUX to the design system, like AIController.addAiResult
export { extract as extractDesignTokens } from 'core/designtoken/DesignTokenExtractor'
export { COLOR_ROLES, TEXT_ROLES } from 'core/designtoken/DesignSystem'
// the menus and tabs of an import get their pages and sections
export { applyMenus, getMenuItemQids } from 'ai/MenuImport'
