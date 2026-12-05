// Example Anime (example media source for a fake site): rotating keys.
//
// The fake player encrypts its stream URL with AES-256-CBC. Real sites rotate keys like these,
// so they live in one file: when a key changes, this is the one-line fix.

export const PLAYER_KEY_HEX = "4d6f636b506c617965724b65792d466f722d596f72696e2d4b69742d32303236";
export const PLAYER_IV_HEX = "596f72696e4b69742d49562d31363421";
