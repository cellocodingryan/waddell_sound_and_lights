const spamFilterConfig = {
  blockedPhrases: [
    "seo services",
    "guaranteed traffic",
    "guest post",
    "casino",
    "crypto recovery",
    "telegram",
    "whatsapp us",
    "unsubscribe",
    "earn money fast",
    "forex",
    "backlinks",
    "click here",
  ],
  suspiciousKeywords: [
    "seo",
    "ranking",
    "traffic",
    "backlink",
    "marketing",
    "promotion",
    "investment",
    "crypto",
    "casino",
    "gambling",
    "loan",
    "forex",
  ],
  blockedEmailFragments: [
    ".ru",
    ".xyz",
    "noreply@",
  ],
  maxLinks: 2,
  minBodyLengthWhenLinking: 20,
  suspiciousKeywordThreshold: 2,
};

function normalize(value) {
  return String(value ?? "").trim();
}

function countLinks(text) {
  return (text.match(/https?:\/\//gi) ?? []).length + (text.match(/\bwww\./gi) ?? []).length;
}

function countKeywordHits(text, keywords) {
  return keywords.reduce((count, keyword) => (
    text.includes(keyword) ? count + 1 : count
  ), 0);
}

export function assessGarbageSpam({ fromEmail, fromName, subject, body }) {
  const email = normalize(fromEmail).toLowerCase();
  const name = normalize(fromName).toLowerCase();
  const subjectText = normalize(subject).toLowerCase();
  const bodyText = normalize(body).toLowerCase();
  const combinedText = `${name}\n${subjectText}\n${bodyText}`;
  const reasons = [];

  for (const fragment of spamFilterConfig.blockedEmailFragments) {
    if (email.includes(fragment)) {
      reasons.push(`blocked_email_fragment:${fragment}`);
    }
  }

  for (const phrase of spamFilterConfig.blockedPhrases) {
    if (combinedText.includes(phrase)) {
      reasons.push(`blocked_phrase:${phrase}`);
    }
  }

  const linkCount = countLinks(combinedText);
  if (linkCount > spamFilterConfig.maxLinks) {
    reasons.push(`too_many_links:${linkCount}`);
  }

  if (linkCount > 0 && bodyText.length < spamFilterConfig.minBodyLengthWhenLinking) {
    reasons.push("short_message_with_link");
  }

  const suspiciousKeywordHits = countKeywordHits(combinedText, spamFilterConfig.suspiciousKeywords);
  if (suspiciousKeywordHits >= spamFilterConfig.suspiciousKeywordThreshold) {
    reasons.push(`suspicious_keywords:${suspiciousKeywordHits}`);
  }

  return {
    blocked: reasons.length > 0,
    reasons,
    config: spamFilterConfig,
  };
}
