const { test } = require('node:test');
const assert = require('node:assert/strict');
const { streamOptions, resolveStreams, validSelection } = require('../dist/services/downloadStreams');

function track(id, languageTag, title, channels) {
  return { id, streamType: 2, languageTag, title, codec: 'ac3', channels };
}

function kingdom() {
  return [1, 2, 3, 4, 5].map(episode => {
    const french = track(episode * 10 + 2, episode === 5 ? 'en' : 'fr',
      episode === 2 ? 'French VFF AC3 2.1' : 'French VFF AC3 2.0', 2);
    const english = track(episode * 10 + 1, 'en', 'English AC3 5.1', 6);
    return {
      metadata: { ratingKey: String(episode) }, mediaIndex: 0, partIndex: 0,
      part: { id: episode, Stream: episode % 2 ? [english, french] : [french, english] },
    };
  });
}

function findVariant(sources, marker) {
  return streamOptions(sources, true).audio.filter(option => option.label.includes(marker));
}

function selectedIds(sources, option) {
  assert.ok(validSelection({ audio: option.id }));
  return resolveStreams(sources, true, { audio: option.id }).resolved.map(item => item.audioId);
}

test('a season resolves the VFF title to the right stream despite the E2 title and E5 language tag', () => {
  const sources = kingdom();
  const choices = findVariant(sources, 'VFF');
  assert.equal(choices.length, 1);
  assert.deepEqual(selectedIds(sources, choices[0]), [12, 22, 32, 42, 52]);
  const reversed = [...sources].reverse();
  assert.equal(findVariant(reversed, 'VFF')[0].id, choices[0].id);
  assert.deepEqual(selectedIds(reversed, choices[0]), [52, 42, 32, 22, 12]);
});

test('the fallback keeps a separate French Canadian dub and the existing exact English choice', () => {
  const sources = kingdom();
  for (const source of sources) {
    source.part.Stream.unshift(track(source.part.id * 10 + 3, 'fr', 'French VFQ AC3 2.0', 2));
  }
  const vff = findVariant(sources, 'VFF');
  const vfq = findVariant(sources, 'VFQ');
  assert.equal(vff.length, 1);
  assert.equal(vfq.length, 1);
  assert.deepEqual(selectedIds(sources, vff[0]), [12, 22, 32, 42, 52]);
  assert.deepEqual(selectedIds(sources, vfq[0]), [13, 23, 33, 43, 53]);

  const exact = ['en', 'English AC3 5.1', 'ac3', 6, false, false, false, false];
  const id = 'match:' + Buffer.from(JSON.stringify(exact)).toString('base64url');
  assert.ok(streamOptions(sources, true).audio.some(option => option.id === id));
  assert.deepEqual(selectedIds(sources, { id }), [11, 21, 31, 41, 51]);
});

test('a previous VFF selection is rejected if one episode loses its unique ordinary French dub', () => {
  const initial = findVariant(kingdom(), 'VFF');
  assert.equal(initial.length, 1);
  const option = initial[0];
  for (const [reason, change] of [
    ['missing', streams => streams.filter(s => s.id !== 22)],
    ['ambiguous', streams => [...streams, { ...streams[0], id: 29 }]],
    ['different dub', streams => streams.map(s => s.id === 22 ? { ...s, title: 'French VFQ AC3 2.1' } : s)],
    ['descriptive audio flag', streams => streams.map(s => s.id === 22 ? { ...s, visualImpaired: true } : s)],
    ['commentary title', streams => streams.map(s => s.id === 22 ? { ...s, title: 'French VFF AC3 2.1 Commentary' } : s)],
  ]) {
    const sources = kingdom();
    sources[1].part.Stream = change(sources[1].part.Stream);
    assert.equal(findVariant(sources, 'VFF').length, 0, reason);
    assert.throws(() => selectedIds(sources, option), /no longer available/, reason);
  }
});

test('a unique language still matches across audio encodings when no track title is present', () => {
  const sources = ['aac', 'flac'].map((codec, index) => ({
    part: { id: index + 1, Stream: [
      { id: index + 7, streamType: 2, languageTag: 'de', language: 'Deutsch', codec, channels: index ? 6 : 2 },
    ] },
  }));
  const options = streamOptions(sources, true).audio;
  assert.equal(options.length, 2);
  assert.equal(options[1].label, 'Deutsch');
  assert.deepEqual(selectedIds(sources, options[1]), [7, 8]);
});
