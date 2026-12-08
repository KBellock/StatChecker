// In-game injury mentions from a game recap (ESPN's AP recap, MLB.com's recap): sentences that say a player got hurt
// or left during this game, leaving out sentences about players who were already out ("played without", "missed",
// "sidelined"). A recap is written after the game, so it's a post-game source for "who got hurt and when".
// Works in the browser (window.RecapInjuries) and in Node (module.exports).
(function (root) {
  const INJURY = /\binjur|\bhurt\b|sprain|strain|concussion|bruise|contusion|cramp|tweak|limp|carted|helped off|stretcher|ruled out|did ?n[o']t return|not return|left the (game|match|field|ice|court)|exited|was removed|leaves? the game|went down|medical (staff|attention)|evaluated|x-rays?|protocol/i;
  const IN_GAME = /\bleft\b|\bexit|did ?n[o']t return|not return|ruled out|was (injured|hurt|helped|carted|removed|forced)|went down|limp|in the (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|1st|2nd|3rd|4th|\d+(st|nd|rd|th)) (quarter|half|period|inning)|early in the|late in the|before half|after (being|taking|a )|during the|on the play|on a (hit|tackle|play|collision|slide)|was hit|took a|\bminute\b|injury time|subbed off|substituted|replaced|forced off/i;
  const ALREADY_OUT = /\bwithout\b|\bmissed\b|\bmissing\b|sidelined|has been out|have been out|was out with|remains? out|returned from|return from|back from|still (out|recovering)|on the injured list|\bIL\b|injured reserve|out for the season|since (he|she) (was|got)|earlier this (season|month|week)|last (week|month|season|game)|previous game|first week/i;
  // Never about an injury suffered in this game: pregame scratches, comebacks, earlier games, offside calls.
  const NOT_THIS_GAME = /before (tip|tip-off|kickoff|kick-off|the game|puck drop|first pitch|the match)|pre-?game|warm-?ups?\b|returning from|returned (after|from)|since returning|first (start|game|appearance) since|\babsence\b|\b\d+ (days|weeks|months) ago|for offside|ruled out for|(saturday|sunday|monday|tuesday|wednesday|thursday|friday)['’]s game|last (game|week|month|season)|\b(since|on|before|against [^.]* on) (jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d|ruled out (saturday|sunday|monday|tuesday|wednesday|thursday|friday)|after being out/i;
  const WHEN = /(first|second|third|fourth|1st|2nd|3rd|4th|fifth|sixth|seventh|eighth|ninth|\d+(?:st|nd|rd|th)) (quarter|half|period|inning)|overtime|before halftime|halftime|early in the game|late in the game|in the (?:\d+)(?:st|nd|rd|th) minute|\b\d{1,3}(?:st|nd|rd|th)? minute|\b\d{1,3}'(?:\+\d+)?/i;

  const strip = html => String(html || '').replace(/<\s*(br|\/p|\/h\d|\/li)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/[ \t]+/g, ' ');

  // Returns [{ text, when }] — when is the time phrase found in the sentence ("second period"), or ''.
  function extract(html) {
    const text = strip(html);
    const out = [];
    for (const para of text.split(/\n+/)) {
      for (const raw of para.split(/(?<=[.!?]["”]?)\s+(?=[A-Z"“])/)) {
        const s = raw.trim();
        if (s.length < 25 || !INJURY.test(s) || !IN_GAME.test(s)) continue;
        // "played without X, still sidelined" is about an earlier injury — unless the sentence also says someone left this game.
        if (NOT_THIS_GAME.test(s)) continue;
        if (ALREADY_OUT.test(s) && !/\bleft\b|\bexit|did ?n[o']t return|ruled out|went down|was injured (on|in|during|when|after)/i.test(s)) continue;
        if (!out.some(o => o.text === s)) out.push({ text: s, when: (WHEN.exec(s) || [''])[0] });
      }
    }
    return out;
  }

  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // HTML box for a page: the sentences, with the time phrase in bold.
  function box(items, source, link) {
    if (!items?.length) return '';
    const hl = it => (it.when ? esc(it.text).replace(esc(it.when), `<strong>${esc(it.when)}</strong>`) : esc(it.text));
    return `<div class="recap-inj"><strong>Injuries mentioned in the game recap</strong> <span class="dim">(${esc(source)}${link ? `, <a href="${esc(link)}" target="_blank" rel="noopener">read it</a>` : ''})</span>
      <ul>${items.map(it => `<li>${hl(it)}</li>`).join('')}</ul>
      <span class="dim small">Picked out of the recap text automatically, written after the game. Check the play-by-play or official reports for the exact time.</span></div>`;
  }

  const api = { extract, strip, box };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RecapInjuries = api;
})(typeof window !== 'undefined' ? window : globalThis);
