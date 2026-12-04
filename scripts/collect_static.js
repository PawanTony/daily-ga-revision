const fs = require('fs');
const path = require('path');
const { DEFAULT_SETTINGS, fetchExamDigest } = require('../collector');

const OUT_PATH = path.join(__dirname, '..', 'daily_digest.json');

(async () => {
  let data = { availableDates: [], digests: {} };
  try {
    if (fs.existsSync(OUT_PATH)) {
      data = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
    }
  } catch (_) {}

  const digest = await fetchExamDigest(DEFAULT_SETTINGS);
  if (digest.items.length > 0) {
    data.digests = data.digests || {};
    data.digests[digest.date] = digest;
    const dates = Object.keys(data.digests).sort().reverse().slice(0, 14);
    const trimmed = {};
    for (const d of dates) trimmed[d] = data.digests[d];
    data.digests = trimmed;
    data.availableDates = dates;
    fs.writeFileSync(OUT_PATH, JSON.stringify(data, null, 2), 'utf8');
    console.log(`Saved ${digest.items.length} exam-relevant headlines for ${digest.date} (filtered out ${digest.filteredOut}).`);
  } else {
    console.log('No items collected.');
  }
})();
