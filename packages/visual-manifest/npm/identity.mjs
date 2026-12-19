// The public identity of the SDK packages, in one place. It sits beside the resolver's build because the public mirror holds this
// crate and builds it there; scripts/sdk/config.mjs passes these on to the repository's own scripts.

/** The npm scope. Switching to a fallback scope is a one-line edit here. */
export const SDK_SCOPE = '@osnova-cpq'
export const SDK_LICENSE = 'Apache-2.0'
export const SDK_NODE_ENGINE = '>=22.12.0'
export const SDK_MIRROR_REPO = 'https://github.com/osnova-cpq/osnova-sdk'
