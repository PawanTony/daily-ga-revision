const http = require('http');
const https = require('https');
const crypto = require('crypto');

const EXAM_RSS_FEEDS = [
  {
    name: 'Banking & RBI Watch',
    category: 'Banking & Economy',
    url: 'https://news.google.com/rss/search?q=RBI+OR+SEBI+OR+NABARD+OR+IRDAI+OR+NPCI+OR+%22repo+rate%22+OR+%22GDP+growth%22+India&hl=en-IN&gl=IN&ceid=IN:en'
  },
  {
    name: 'Schemes & Cabinet (PIB)',
    category: 'Schemes & Cabinet',
    url: 'https://news.google.com/rss/search?q=%22Union+Cabinet%22+OR+%22PM+Modi+launches%22+OR+Yojana+OR+%22government+scheme%22+India&hl=en-IN&gl=IN&ceid=IN:en'
  },
  {
    name: 'Appointments & Governance',
    category: 'Appointments',
    url: 'https://news.google.com/rss/search?q=%22appointed+as%22+OR+%22takes+charge+as%22+OR+%22sworn+in+as%22+OR+%22Chief+Justice%22+OR+Governor+India&hl=en-IN&gl=IN&ceid=IN:en'
  },
  {
    name: 'Railways, ISRO & Defence',
    category: 'Railways, Defence & Space',
    url: 'https://news.google.com/rss/search?q=%22Indian+Railways%22+OR+%22Vande+Bharat%22+OR+ISRO+OR+DRDO+OR+%22military+exercise%22+India&hl=en-IN&gl=IN&ceid=IN:en'
  },
  {
    name: 'World Summits & Global Orgs',
    category: 'World Summits & Orgs',
    url: 'https://news.google.com/rss/search?q=UN+OR+IMF+OR+%22World+Bank%22+OR+ADB+OR+WTO+OR+BRICS+OR+G20+OR+G7+summit+treaty&hl=en-IN&gl=IN&ceid=IN:en'
  },
  {
    name: 'Awards, Sports & Indices',
    category: 'Awards, Sports & Indices',
    url: 'https://news.google.com/rss/search?q=%22Nobel%22+OR+%22Padma%22+OR+%22Bharat+Ratna%22+OR+%22Global+Index%22+OR+ICC+OR+Olympics+OR+Chess+India&hl=en-IN&gl=IN&ceid=IN:en'
  },
  {
    name: 'UN News Global',
    category: 'World Summits & Orgs',
    url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml'
  },
  {
    name: 'BBC World',
    category: 'World Summits & Orgs',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml'
  }
];

const NOISE_REGEX = /\b(bollywood|hollywood|tollywood|box office|trailer|teaser|ott|netflix|bigg boss|celebrity|horoscope|zodiac|astrology|recipe|fashion|beauty tips|stock price|share price|sensex|nifty|intraday|multibagger|buy or sell|target price|dream11|fantasy cricket|murder|robbery|theft|arrested for|viral video|meme|dating|wedding|divorce)\b/i;

const TOPIC_RULES = [
  {
    category: 'Banking & Economy',
    exams: ['SBI / RRB Mains', 'Group 2'],
    regex: /\b(rbi|reserve bank|sebi|nabard|sidbi|irdai|pfrda|npci|upi|repo rate|monetary policy|mpc|inflation|cpi|gdp|imf|world bank|adb|fitch|moody|s&p|gst|fiscal|exports|forex|psu bank|sbi|hdfc|icici|lic|ibbi|fsib|credit guarantee|small savings)\b/i
  },
  {
    category: 'Schemes & Cabinet',
    exams: ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2'],
    regex: /\b(yojana|scheme|mission|abhiyan|cabinet|pib|parliament|bill|act|amendment|niti aayog|budget|subsidy|pension|insurance|pm-kisan|pmay|ayushman|mudra|svanidhi|mgnrega|vb-g ram g|surya ghar|vishwakarma|vidyalaxmi|national policy)\b/i
  },
  {
    category: 'Appointments',
    exams: ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2'],
    regex: /\b(appointed|takes charge|assumed charge|sworn in|elected as|re-appointed|chairperson|chairman|governor|chief minister|chief justice|election commissioner|director general|md & ceo|secretary|president of|prime minister of)\b/i
  },
  {
    category: 'Railways, Defence & Space',
    exams: ['RRB NTPC / SM', 'Group 2'],
    regex: /\b(indian railways|railway board|vande bharat|amrit bharat|kavach|bullet train|metro rail|isro|drdo|satellite|pslv|gslv|gaganyaan|chandrayaan|missile|submarine|naval|air force|army chief|cds|exercise|defence|hal|brahmos)\b/i
  },
  {
    category: 'World Summits & Orgs',
    exams: ['RRB NTPC / SM', 'SBI / RRB Mains', 'Group 2'],
    regex: /\b(united nations|un |unesco|unicef|who|wto|brics|g20|g7|sco|asean|quad|nato|cop\d+|summit|bilateral|mou|treaty|agreement|diplomatic|prime minister visits|state visit)\b/i
  },
  {
    category: 'Awards, Sports & Indices',
    exams: ['RRB NTPC / SM', 'SBI / RRB Mains', 'Group 2'],
    regex: /\b(nobel|padma|bharat ratna|booker|khel ratna|arjuna award|dadasaheb|sahitya akademi|oscar|grammy|index|ranking|report|olympics|asian games|commonwealth|world cup|icc|bcci|grandmaster|chess|badminton|neeraj chopra|world record)\b/i
  }
];

const DEFAULT_SETTINGS = {
  examOnly: true,
  targetExams: ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2']
};

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function fetchUrl(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(
      url,
      { headers: { 'User-Agent': 'DailyGARevisionHub/1.0' }, timeout: 9000 },
      res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
          const next = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          res.resume();
          return fetchUrl(next, redirects - 1).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    req.on('timeout', () => { req.destroy(new Error('Request timeout')); });
    req.on('error', reject);
  });
}

function decodeXml(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItems(xml, feedMeta) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, 15)) {
    const title = decodeXml((block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    const link = decodeXml((block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) || [])[1]);
    const desc = decodeXml((block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i) || [])[1]);
    const pubDate = decodeXml((block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1]);
    if (!title) continue;
    items.push({
      id: crypto.createHash('md5').update(`${feedMeta.name}:${title}`).digest('hex').slice(0, 12),
      title,
      summary: desc.slice(0, 240),
      link,
      pubDate,
      source: feedMeta.name,
      feedCategory: feedMeta.category
    });
  }
  return items;
}

function classifyExamRelevance(item, settings) {
  const text = `${item.title} ${item.summary}`;
  if (NOISE_REGEX.test(text)) return { relevant: false, reason: 'noise' };

  const matchedTopics = [];
  const examSet = new Set();
  for (const rule of TOPIC_RULES) {
    if (rule.regex.test(text)) {
      matchedTopics.push(rule.category);
      rule.exams.forEach(e => examSet.add(e));
    }
  }

  if (settings.examOnly && matchedTopics.length === 0) {
    return { relevant: false, reason: 'off-syllabus' };
  }

  const category = matchedTopics[0] || item.feedCategory;
  const exams = examSet.size > 0 ? Array.from(examSet) : ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2'];

  if (settings.examOnly && Array.isArray(settings.targetExams) && settings.targetExams.length > 0) {
    if (!exams.some(e => settings.targetExams.includes(e))) {
      return { relevant: false, reason: 'outside-target-exams' };
    }
  }

  return { relevant: true, category, exams, relevanceScore: matchedTopics.length };
}

async function fetchExamDigest(settingsOverride) {
  const settings = { ...DEFAULT_SETTINGS, ...(settingsOverride || {}) };
  const results = await Promise.allSettled(
    EXAM_RSS_FEEDS.map(async feed => parseRssItems(await fetchUrl(feed.url), feed))
  );

  const seenTitles = new Set();
  const collected = [];
  const sourceStatus = [];
  let filteredOut = 0;

  results.forEach((r, idx) => {
    const feed = EXAM_RSS_FEEDS[idx];
    if (r.status === 'fulfilled') {
      let kept = 0;
      for (const item of r.value) {
        const norm = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
        if (seenTitles.has(norm)) continue;
        seenTitles.add(norm);
        const cls = classifyExamRelevance(item, settings);
        if (!cls.relevant) {
          filteredOut++;
          continue;
        }
        kept++;
        collected.push({
          id: item.id,
          title: item.title,
          summary: item.summary,
          link: item.link,
          pubDate: item.pubDate,
          source: item.source,
          category: cls.category,
          exams: cls.exams,
          relevanceScore: cls.relevanceScore
        });
      }
      sourceStatus.push({ name: feed.name, ok: true, count: kept });
    } else {
      sourceStatus.push({ name: feed.name, ok: false, error: r.reason?.message || 'Fetch failed' });
    }
  });

  collected.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));

  return {
    date: todayStr(),
    fetchedAt: new Date().toISOString(),
    examOnly: Boolean(settings.examOnly),
    targetExams: settings.targetExams,
    filteredOut,
    sourceStatus,
    items: collected
  };
}

module.exports = { DEFAULT_SETTINGS, todayStr, fetchExamDigest };
