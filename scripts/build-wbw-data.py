#!/usr/bin/env python3
"""Build data/wbw/<surah>.json.
Usage: build-wbw-data.py wordbyword.db quran-morphology.txt data.json
  wordbyword.db        github.com/SadaqaWorks/Word-By-Word-Quran-Android (Bengali)
  quran-morphology.txt github.com/mustafa0x/quran-morphology (Quranic Arabic Corpus)
  data.json            npm @kmaslesa/holy-quran-word-by-word-full-data (Quran.com English + transliteration)
Fails on any word-count or letter mismatch."""
import sys, json, sqlite3, re, unicodedata, collections

def skel(s):
    s = unicodedata.normalize('NFD', s)
    s = re.sub('[^\u0621-\u063a\u0641-\u064a\u0671-\u06d3]', '', s)
    return s.replace('\u0671', '\u0627').replace('\u0649', '\u064a').replace('\u0621', '')

CONS = {'th':'স','kh':'খ','dh':'য','sh':'শ','gh':'গ','b':'ব','t':'ত','j':'জ','ḥ':'হ','d':'দ','r':'র','z':'য','s':'স',
        'ṣ':'স','ḍ':'দ','ṭ':'ত','ẓ':'য','f':'ফ','q':'ক','k':'ক','l':'ল','m':'ম','n':'ন','h':'হ'}
VOW = {'a':('আ','া'),'ā':('আ','া'),'i':('ই','ি'),'ī':('ঈ','ী'),'u':('উ','ু'),'ū':('ঊ','ূ'),'e':('এ','ে'),'o':('ও','ো')}
UNIT = re.compile("th|kh|dh|sh|gh|.")

def bangla(latin, arabic):
    """Approximate Bengali reading of the Quran.com Latin transliteration."""
    if latin.startswith('l-') and unicodedata.normalize('NFD', arabic).startswith('\u0671'):
        latin = 'a' + latin          # word read on its own: the article keeps its vowel
    s = re.sub(r'l-(th|dh|sh|[tdrzsṣḍṭẓnl])', r'\1\1', latin).replace('-', '')
    hamza = re.search('[\u0621\u0623-\u0626\u0654\u0655]', arabic)
    u = UNIT.findall(s); out = ''; prev = None; i = 0
    while i < len(u):
        c = u[i]; v = VOW.get(u[i+1]) if i+1 < len(u) else None
        if c in VOW: out += VOW[c][0]
        elif c == "'":
            if hamza and prev in VOW: out += '’'
        elif c == 'ʿ':
            out += '‘'
        elif c == 'y' and u[i+1:i+2] == ['y'] and i+2 < len(u) and u[i+2] in VOW:
            out += 'য়্য' + VOW[u[i+2]][1]; i += 2
        elif c in 'wy':
            if v: out += ('ওয়' if c == 'w' else 'ইয়') + v[1]; i += 1
            else: out += 'ও' if c == 'w' else 'ই'
        elif c in CONS:
            if prev == c: out += '্'
            out += CONS[c]
            if v: out += v[1]; i += 1
        prev = u[i]; i += 1
    return out

db, morph, qcom = sys.argv[1:4]
bn = collections.defaultdict(list)
for s,a,ar,b in sqlite3.connect(db).execute('select surah_id,verse_id,words_ar,translate_bn from bywords order by surah_id,verse_id,words_id'):
    bn[(s,a)].append([ar, b.replace('"', '').strip()])
corpus = collections.defaultdict(lambda: collections.defaultdict(list))
for line in open(morph, encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) == 4:
        s,a,w,_ = map(int, p[0].split(':')); corpus[(s,a)][w].append(p[1:])
en = {}
for page in json.load(open(qcom, encoding='utf-8')):
    for ay in page['ayahs']:
        for w in ay['words']:
            if w.get('char_type_name') == 'word':
                s,a = map(int, w['parentAyahVerseKey'].split(':'))
                en[(s,a,w['position'])] = (w['translation']['text'] or '', w['transliteration']['text'] or '')

surahs = collections.defaultdict(list); bad = []; total = 0
for key in sorted(corpus):
    s,a = key; words = [corpus[key][i] for i in sorted(corpus[key])]; src = bn[key]; out = []; j = 0
    for i, segs in enumerate(words, 1):
        ar = ''.join(x[0] for x in segs); take = src[j:j+1]; j += 1
        while take and len(skel(''.join(t[0] for t in take))) < len(skel(ar)) and j < len(src):
            take.append(src[j]); j += 1
        if not take or skel(''.join(t[0] for t in take)) != skel(ar) or (s,a,i) not in en:
            bad.append((s,a,i,ar,[t[0] for t in take])); continue
        e, tl = en[(s,a,i)]
        out.append([ar, ' '.join(t[1] for t in take if t[1]), e, tl, bangla(tl, ar), [' '.join(x) for x in segs]])
    if j != len(src): bad.append((s,a,'extra'))
    total += len(out); surahs[s].append(out)
print('ayahs', len(corpus), 'words', total, 'mismatches', len(bad))
for b in bad[:25]: print(b)
if bad: sys.exit(1)
for s, ayahs in surahs.items():
    json.dump({'a': ayahs}, open(f'data/wbw/{s}.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
