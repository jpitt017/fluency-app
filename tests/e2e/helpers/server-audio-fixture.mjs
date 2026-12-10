/** Enable only the public capability in an isolated browser fixture. Update
 * both HTML and React Flight, so hydration cannot restore the server's false.
 * No key, provider request or production flag is involved. */
export function enableServerAudioFixture(body) {
  return body
    .replaceAll('data-british-audio-enabled="false"', 'data-british-audio-enabled="true"')
    .replaceAll('"data-british-audio-enabled":"false"', '"data-british-audio-enabled":"true"')
    .replaceAll('\\"data-british-audio-enabled\\":\\"false\\"', '\\"data-british-audio-enabled\\":\\"true\\"');
}
