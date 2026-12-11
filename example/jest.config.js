module.exports = {
  preset: 'react-native',
  // `@noble/secp256k1` ships ES modules only, so Jest has to transform it like the RN packages.
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|@noble)/)'],
};
