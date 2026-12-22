const signedMac = !!process.env.CSC_LINK

module.exports = {
  appId: 'tw.laobanhao.app',
  productName: '老闆好',
  files: ['out/**/*'],
  artifactName: 'Laobanhao-${version}-${arch}.${ext}',
  publish: { provider: 'github', owner: 'laobanhao-tw', repo: 'laobanhao' },
  releaseInfo: { releaseNotesFile: 'release-notes.md' },
  extraMetadata: { signedMac },
  mac: {
    target: ['dmg', 'zip'],
    ...(signedMac ? { hardenedRuntime: true, notarize: true, forceCodeSigning: true } : { identity: null }),
  },
  win: { target: 'nsis', signExecutable: false },
  nsis: { shortcutName: '老闆好', uninstallDisplayName: '老闆好' },
}
