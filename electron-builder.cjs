const signedMac = !!process.env.CSC_LINK

module.exports = {
  appId: 'tw.huoban.office',
  productName: 'Huoban Office',
  files: ['out/**/*'],
  artifactName: '${name}-${version}-${arch}.${ext}',
  publish: { provider: 'github', owner: 'huoban-office', repo: 'huoban-office' },
  releaseInfo: { releaseNotesFile: 'release-notes.md' },
  extraMetadata: { signedMac },
  mac: {
    target: ['dmg', 'zip'],
    ...(signedMac ? { hardenedRuntime: true, notarize: true, forceCodeSigning: true } : { identity: null }),
  },
  win: { target: 'nsis', signAndEditExecutable: false },
}
