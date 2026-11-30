#!/usr/bin/env python3
"""サカミチア データ自動更新スクリプト

出典: Sakamichi Universe オープンデータ (meaning-of-goodbye.com/sakamichi-search/)
      Google Sheets CSV エクスポートを毎回取得して差分を取り込む。

ルール:
- ライブ: 開催済み（公演日 < 今日・JST）のみ追加。【中止】公演は追加しない。
  既存公演は一切変更しない（坂道日和由来の検証済みセンター/出演者を保持するため）。
- 楽曲: CSVに新規追加された曲を取り込む。センターはフォーメーションCSVの
  センターフラグから補完（既存値は上書きしない。手動上書き指定は最後に再適用）。
- フォーメーション: 公式発表分（既存データで official=true）と確認済み分
  （verified=true。複数の資料と照合済みのもの）は保持し、それ以外は
  CSVの最新データで再構築する。行0のみの曲は歌唱メンバー一覧として取り込む。
- メンバー: 差分があれば報告のみ（名簿は旧サイト由来データが正）。

出力: 変更内容のJSONサマリーを標準出力に表示。変更があれば配布用ZIPも生成する。
"""
import csv, datetime, json, os, re, sys, urllib.parse, urllib.request, zipfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import name_expand as nx  # 備考の略称（C影山など）をフルネーム化する共通処理
import build_live_index as bli  # 曲名・メンバー検索の索引

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(BASE, 'tools', '.universe-cache')
WS = os.path.expanduser('~/workspace')
TODAY = datetime.now(ZoneInfo('Asia/Tokyo')).strftime('%Y-%m-%d')

SHEETS = {
    'main': 'https://docs.google.com/spreadsheets/d/13nV17Gm9z5kITFnfsXOLsN9BO476KWjlh9RclSBzU-w/gviz/tq?tqx=out:csv&sheet=',
    'Nset': 'https://docs.google.com/spreadsheets/d/1DTmlTKMhkiEeiPmVng1uRJEDp1og7KzoN-HMMW3m8V4/gviz/tq?tqx=out:csv&sheet=',
    'Sset': 'https://docs.google.com/spreadsheets/d/1wz5EUR3tMZQLXts-5ExOdEEc_qrWSGsPKfjjHKEFh0I/gviz/tq?tqx=out:csv&sheet=',
    'Hset': 'https://docs.google.com/spreadsheets/d/1_76VitLQL6GrHracWOZVuPUGgPKsRlKqgQPo4DuwNBs/gviz/tq?tqx=out:csv&sheet=',
    'Nform': 'https://docs.google.com/spreadsheets/d/1511n4YNUdSZD_xDM81dpdUkPaO91Frgxu4FQU-TcfIE/gviz/tq?tqx=out:csv&sheet=',
    'Sform': 'https://docs.google.com/spreadsheets/d/1ZXyo5k47wvrRS_XIcbkfPsj7I8DLOfxH9MBzK46kxyg/gviz/tq?tqx=out:csv&sheet=',
    'Hform': 'https://docs.google.com/spreadsheets/d/1XghzjFFhcQyMM-9LWfVeRtiS1K9xYMGbNI9kyIf-260/gviz/tq?tqx=out:csv&sheet=',
}
FILES = {
    'Nmember': 'main', 'Smember': 'main', 'Hmember': 'main',
    'Nsongs': 'main', 'Ssongs': 'main', 'Hsongs': 'main',
    'Nwriter': 'main', 'Narranger': 'main', 'Swriter': 'main', 'Sarranger': 'main',
    'Hwriter': 'main', 'Harranger': 'main',
    'Nsetlist': 'Nset', 'Nlive_remarks': 'Nset',
    'Ssetlist': 'Sset', 'Slive_remarks': 'Sset',
    'Hsetlist': 'Hset', 'Hlive_remarks': 'Hset',
    'Nformation': 'Nform', 'Sformation': 'Sform', 'Hformation': 'Hform',
}
# イザベルについて: ユニット曲でセンターはいない（CSVの中央2人が機械的にセンター扱いされるのを打ち消す）
CENTER_OVERRIDES = {'太陽ノック': '生駒里奈', '五月雨よ': '田村保乃', 'イザベルについて': '', '世界はここにある': '吉田綾乃クリスティー・岩本蓮加・梅澤美波・伊藤理々杏'}
# 種別の上書き：出典CSVでは欅坂46シングル収録のけやき坂46曲が genre「表題曲/リード曲」
# （ひらがな側のリード曲の意）になっているが、本サイトの「表題曲」はシングルの表題曲の
# 意味（ユーザー定義 2026-10-30）なので、カップリング曲（全員）に直す（2026-11-03ユーザー指摘）。
# 対象は欅坂46の各シングルに1曲ずつある、けやき坂46の全員曲7曲。
TYPE_OVERRIDES = {'ひらがなけやき': 'カップリング曲（全員）', '誰よりも高く跳べ！': 'カップリング曲（全員）',
                  '僕たちは付き合っている': 'カップリング曲（全員）', 'それでも歩いてる': 'カップリング曲（全員）',
                  'イマニミテイロ': 'カップリング曲（全員）', 'ハッピーオーラ': 'カップリング曲（全員）',
                  '君に話しておきたいこと': 'カップリング曲（全員）'}
# 読みの上書き：出典CSVの誤記を正す（2026-11-09の全曲監査で、タイトルの表記・
# うたてんのよみ・ファンWiki・カラオケ登録読みなど複数サイトと照合して確定）。
YOMI_OVERRIDES = {'私のために 誰かのために': 'わたしのためにだれかのために',
                  '僕が行かなきゃ誰が行くんだ？': 'ぼくがいかなきゃだれがいくんだ',
                  'タイムマシーンでYeah!': 'たいむましーんでいぇい',
                  'もう一曲 欲しいのかい？': 'もういっきょくほしいのかい',
                  '嵐の前、世界の終わり': 'あらしのまえせかいのおわり'}
GROUP_PREFIX = {'乃木坂46': 'nogi', '櫻坂46': 'sakura', '欅坂46': 'keyaki', '日向坂46': 'hinata', 'けやき坂46': 'hiragana'}
FAM_OF_PREFIX = {'nogi': 'N', 'sakura': 'S', 'keyaki': 'S', 'hinata': 'H', 'hiragana': 'H'}

def fetch_all():
    os.makedirs(CACHE, exist_ok=True)
    for name, book in FILES.items():
        url = SHEETS[book] + name
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read()
        with open(os.path.join(CACHE, name + '.csv'), 'wb') as f:
            f.write(data)

def rows(name):
    with open(os.path.join(CACHE, name + '.csv'), encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))

def norm(s):
    # 照合用正規化：空白除去＋アポストロフィの表記揺れ（’‘→'）を吸収する。
    # 固有名詞の表記は公式優先のため、保存されるタイトル自体は変更しない（2026-11-06）。
    return (s or '').replace(' ', '').replace('　', '').replace('’', "'").replace('‘', "'")

def song_yomi(reading, title=''):
    """楽曲シートの reading（「本読み、略称」形式）から本読みだけを取り、ひらがなに統一する。

    ただし読み自体に「、」が含まれる曲（例：「嵐の前、世界の終わり」の読みは
    「あらしのまえ、せかいのおわり」）では、最初の部分だけではタイトル全体を
    カバーできない。タイトルの日本語文字数を目安に、読みがそれより短い間は
    次の部分を連結する（略称は通常この条件では連結されない）。
    """
    parts = [p.strip() for p in (reading or '').split('、')]
    parts = [p for p in parts if p]
    if not parts:
        return ''
    core = re.split(r'[（(]', title or '')[0]  # 「(6期生 ver.)」等の注記は読みに含まれない
    jp = len([c for c in core if 'ぁ' <= c <= 'ヶ' or '一' <= c <= '龯' or c in '々ー'])
    r = parts[0]
    i = 1
    while len(r) < jp and i < len(parts):
        r += parts[i]
        i += 1
    r = re.sub(r'^[！!？?・〜~\s]+|[！!？?・〜~\s]+$', '', r)
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in r)

def clean_genre(g):
    return re.sub(r'^\d+', '', (g or '').strip())

def live_group(fam, date):
    if fam == 'N':
        return '乃木坂46'
    if fam == 'S':
        return '欅坂46' if date <= '2020-10-13' else '櫻坂46'
    return 'けやき坂46' if date <= '2019-02-28' else '日向坂46'

def update_lives(summary):
    lp = os.path.join(BASE, 'data/lives.json')
    lives = json.load(open(lp))
    have = defaultdict(set)
    for l in lives:
        p = l['id'].split('-')
        have[FAM_OF_PREFIX[p[0]]].add(p[1])
    # 重複追加防止: (グループ, タイトル, 日付, 時刻, 会場) が既存と一致する公演は追加しない
    have_key = {(l['group'], l['title'], l['date'], l.get('time'), l.get('venue')) for l in lives}
    remarks = {}
    for fam, fn in [('N', 'Nlive_remarks'), ('S', 'Slive_remarks'), ('H', 'Hlive_remarks')]:
        for r in rows(fn):
            remarks[(fam, r['liveid'])] = r
    members = json.load(open(os.path.join(BASE, 'data/members.json')))
    all_names = set(m['name'] for m in members)
    group_members = nx.build_group_members(members)

    def _iso(d):
        p = (d or '').strip().split('-')
        return f'{int(p[0]):04d}-{int(p[1]):02d}-{int(p[2]):02d}' if len(p) == 3 else None

    activity = {}
    for fn in ('Nmember', 'Smember', 'Hmember'):
        for r in rows(fn):
            name = (r.get('name1') or '').strip()
            join, grad = _iso(r.get('joindate')), _iso(r.get('graduatedate'))
            if name and join:
                if name in activity:
                    old = activity[name]
                    join = min(join, old[0])
                    grad = None if (grad is None or old[1] is None) else max(grad, old[1])
                activity[name] = (join, grad)
    added = []
    for fam, fn in [('N', 'Nsetlist'), ('S', 'Ssetlist'), ('H', 'Hsetlist')]:
        byshow = defaultdict(list)
        for r in rows(fn):
            byshow[r['liveid']].append(r)
        for lid, tracks in byshow.items():
            if lid in have[fam]:
                continue
            head = tracks[0]
            date = head['livedate']
            if not date or date >= TODAY:
                continue
            if '【中止】' in head['liveseries']:
                continue
            # 曲順（kyokume）が空の行は公演ヘッダ行なので、セトリとしては数えない。
            # セトリ未公表（ヘッダ行のみ）の公演は追加しない（2026-11-30：日付未定の
            # 公演ヘッダ行で int('') 例外が発生し、全体の取り込みが止まる事故の対策）。
            songs = [r for r in tracks if (r.get('kyokume') or '').strip()]
            if not songs:
                continue
            group = live_group(fam, date)
            dup_key = (group, head['liveseries'], date, head['starttime'], head['stage'])
            if dup_key in have_key:
                continue
            have_key.add(dup_key)
            prefix = GROUP_PREFIX[group]
            sid = f"{prefix}-{lid}-{date}-{head['starttime']}".replace(':', '')
            tags = []
            for g in [clean_genre(head.get('livegenre2')), clean_genre(head.get('livegenre'))]:
                if g and g not in tags:
                    tags.append(g)
            if group == '乃木坂46':
                # 乃木坂の「真夏の全国ツアー」は「全国ツアー」にまとめる（ユーザー指定）
                tags = ['/'.join('全国ツアー' if seg == '真夏の全国ツアー' else seg
                                 for seg in t.split('/')) for t in tags]
                tags = list(dict.fromkeys(tags))
            lives.append({'id': sid, 'date': date, 'group': group, 'title': head['liveseries'],
                          'venue': head['stage'], 'region': head['region'], 'tags': tags,
                          'songCount': len(songs), 'time': head['starttime']})
            sl = []
            for r in sorted(songs, key=lambda x: int(x['kyokume'])):
                n = int(r['kyokume'])
                sec = 'main' if n < 100 else ('encore' if n < 200 else 'double')
                item = {'sec': sec, 'title': r['title']}
                if r.get('remark'):
                    item['remark'] = r['remark']
                sl.append(item)
            det = {'id': sid, 'setlist': sl}
            rk = remarks.get((fam, lid))
            if rk:
                if rk.get('live_remarks'):
                    det['note'] = rk['live_remarks']
                if rk.get('reference_url'):
                    det['ref'] = rk['reference_url']
            # 備考の略称をフルネーム化（C〜はセンターとして取り出す。同姓は公演日の在籍で判別）
            nx.normalize_show(det, group, members, group_members, all_names, Counter(), Counter(),
                              date=date, activity=activity)
            with open(os.path.join(BASE, 'data/shows', sid + '.json'), 'w', encoding='utf-8') as f:
                json.dump(det, f, ensure_ascii=False, separators=(',', ':'))
            added.append(f"{date} {group} {head['liveseries']}")
    if added:
        json.dump(lives, open(lp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    if added or not os.path.exists(os.path.join(BASE, 'data/live-index.json')):
        bli.write_index(BASE)
        summary['live_index'] = 'rebuilt'
    summary['lives_added'] = added
    summary['lives_total'] = len(lives)

def song_type(genre, release=''):
    g = (genre or '').split(':', 1)[-1].split('：', 1)[-1]
    if '表題曲' in g:
        # 表題曲は「シングルの表題曲」の意味で使う。アルバムのリード曲は別種別にする（ユーザー定義 2026-10-30）
        return 'アルバムリード曲' if 'AL' in (release or '') else '表題曲'
    if 'アンダー' in g:
        return 'アンダー曲'
    if 'ユニット' in g:
        return 'ユニット曲'
    if '期別' in g:
        return '期別曲'
    if 'ソロ' in g:
        return 'ソロ曲'
    if 'BACKS' in g:
        return 'BACKS曲'
    if '選抜曲' in g:
        return 'カップリング曲（選抜・全員）'
    return g.replace('/', '・').replace('ほか', '')

def build_formations():
    out = {}
    for sf, ff, mf in [('Nsongs', 'Nformation', 'Nmember'), ('Ssongs', 'Sformation', 'Smember'), ('Hsongs', 'Hformation', 'Hmember')]:
        songs = {r['songid']: r for r in rows(sf)}
        mem = {r['mid']: r['name1'] for r in rows(mf)}
        by = defaultdict(list)
        for r in rows(ff):
            by[r['songid']].append(r)
        for sid, rs in by.items():
            title = songs.get(sid, {}).get('title')
            if not title:
                continue
            rowmap = defaultdict(list)
            for r in rs:
                rowmap[r['row']].append(r)
            centers = [c for c in (mem.get(r['mid'], '') for r in rs if r['center'] in ('1', '2')) if c]
            if set(rowmap.keys()) == {'0'}:
                vocal = [v for v in (mem.get(r['mid'], '') for r in sorted(rs, key=lambda x: int(x['position']))) if v]
                if vocal:
                    out[norm(title)] = {'vocal': vocal, 'centers': centers}
                else:
                    remark = next((r.get('remark') for r in rs if r.get('remark')), '')
                    if remark:
                        out[norm(title)] = {'note': remark.replace('　', ' '), 'centers': centers}
            else:
                ordered = []
                for rk in sorted(rowmap, key=lambda x: int(x)):
                    ordered.append([v for v in (mem.get(m['mid'], '') for m in sorted(rowmap[rk], key=lambda x: int(x['position']))) if v])
                ordered = [r for r in ordered if r]
                ordered.reverse()
                if ordered:
                    out[norm(title)] = {'rows': ordered, 'centers': centers}
    return out

# 乃木坂46|初恋の人を今でも: 市來玲奈は学業のため7thシングル不参加だがUniverse CSVに混入しているため、
# 2026-11-07に手修正した13人の並びを保持する（entamedata・u-ff・Wikipediaで確認）。
KEEP_FORMATIONS = {'坂道選抜|Audition', '坂道AKB|誰のことを一番 愛してる？', '坂道AKB|国境のない時代', '坂道AKB|初恋ドア', '乃木坂46|初恋の人を今でも'}

def update_songs_and_formations(summary):
    sp = os.path.join(BASE, 'data/songs.json')
    songs = json.load(open(sp))
    by_title = {norm(s['title']): s for s in songs}
    csv_forms = build_formations()
    readings = {}
    for sf in ['Nsongs', 'Ssongs', 'Hsongs']:
        for r in rows(sf):
            if r.get('title') and r.get('reading'):
                readings[norm(r['title'])] = song_yomi(r['reading'], r['title'])
    writers, arrangers = defaultdict(list), defaultdict(list)
    for sf, wf, af in [('Nsongs', 'Nwriter', 'Narranger'), ('Ssongs', 'Swriter', 'Sarranger'), ('Hsongs', 'Hwriter', 'Harranger')]:
        s_map = {r['songid']: r['title'] for r in rows(sf)}
        for r in rows(wf):
            if s_map.get(r['songid']):
                writers[norm(s_map[r['songid']])].append(r['writer'])
        for r in rows(af):
            if s_map.get(r['songid']):
                arrangers[norm(s_map[r['songid']])].append(r['arranger'])
    group_of_col = {'KZ': '欅坂46', 'SZ': '櫻坂46', 'HK': 'けやき坂46', 'HZ': '日向坂46', 'WK': '欅坂46', 'SP': '坂道AKB'}
    added = []
    for sf in ['Nsongs', 'Ssongs', 'Hsongs']:
        for r in rows(sf):
            t = norm(r['title'])
            if not t or t == 'その他' or r.get('release') == 'others':
                continue
            if t in by_title:
                continue
            if sf == 'Nsongs':
                group, sid = '乃木坂46', f"N-{r['songid']}"
                special = ''
            else:
                col = r.get('group') or ''
                if col == 'ZZ':
                    continue
                group = group_of_col.get(col)
                if not group:
                    continue
                sid = f"{'S' if sf == 'Ssongs' else 'H'}-{col}{int(r.get('serial') or r['songid']):03d}"
                special = '坂道合同' if col == 'WK' else ''
            date = (r.get('releasedate') or '').replace('/', '-')
            parts = date.split('-')
            if len(parts) == 3 and parts[1].isdigit() and parts[2].isdigit():
                date = f"{parts[0]}-{int(parts[1]):02d}-{int(parts[2]):02d}"
            entry = {'id': sid, 'title': r['title'], 'group': group,
                     'year': int(date[:4]) if date[:4].isdigit() else 0, 'date': date,
                     'type': song_type(r.get('genre'), r.get('release')), 'center': '', 'release': r.get('release') or '',
                     'writers': writers.get(t, []), 'arrangers': arrangers.get(t, []),
                     'ord': None, 'genre': r.get('genre') or '', 'yomi': song_yomi(r.get('reading'), r['title'])}
            if special:
                entry['special'] = special
            f = csv_forms.get(t)
            if f and f['centers']:
                entry['center'] = '・'.join(dict.fromkeys(c for c in f['centers'] if c))
            songs.append(entry)
            by_title[t] = entry
            added.append(f"{date} {group} {r['title']}")
    filled = 0
    for s in songs:
        if not s.get('center'):
            f = csv_forms.get(norm(s['title']))
            if f and f['centers']:
                c = '・'.join(dict.fromkeys(x for x in f['centers'] if x))
                if c:
                    s['center'] = c
                    filled += 1
    for title, center in CENTER_OVERRIDES.items():
        s = by_title.get(norm(title))
        if s:
            s['center'] = center
    for title, typ in TYPE_OVERRIDES.items():
        s = by_title.get(norm(title))
        if s:
            s['type'] = typ
    for title, yomi in YOMI_OVERRIDES.items():
        s = by_title.get(norm(title))
        if s:
            s['yomi'] = yomi
    # センター表記を名簿の正式表記に統一する（川崎桜→川﨑桜などの異体字ゆれ対策）
    _VAR = {'﨑': '崎', '神': '神', '髙': '高', '邊': '辺', '邉': '辺', '齋': '斉', '齊': '斉', '澤': '沢', '眞': '真', '櫻': '桜', '檜': '桧', '嶋': '島', '瀨': '瀬', '惠': '恵', '寬': '寛', '增': '増', '榮': '栄', '龍': '竜', '學': '学', '舘': '館', '德': '徳', '內': '内', '綠': '緑', '緖': '緒', '啟': '啓', '祿': '禄'}
    def _nn(s):
        return ''.join(_VAR.get(c, c) for c in s.replace(' ', '').replace('　', ''))
    _roster = [m['name'] for m in json.load(open(os.path.join(BASE, 'data/members.json'), encoding='utf-8'))]
    _nmap = {}
    for _n in _roster:
        _nmap.setdefault(_nn(_n), []).append(_n)
    for s in songs:
        if s.get('center'):
            _toks = []
            for _t in s['center'].split('・'):
                _tt = _t.strip()
                if _tt not in _roster and len(_nmap.get(_nn(_tt), [])) == 1:
                    _toks.append(_nmap[_nn(_tt)][0])
                else:
                    _toks.append(_t)
            s['center'] = '・'.join(_toks)
    for s in songs:
        if not s.get('yomi') and readings.get(norm(s['title'])):
            s['yomi'] = readings[norm(s['title'])]
    json.dump(songs, open(sp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    summary['songs_added'] = added
    summary['centers_filled'] = filled
    summary['songs_total'] = len(songs)
    fp = os.path.join(BASE, 'data/formations.json')
    old = json.load(open(fp))
    newf = {}
    kept_official = 0
    for key, v in old.items():
        if v.get('official') or v.get('external') or v.get('verified') or key in KEEP_FORMATIONS:
            newf[key] = v
            kept_official += 1
    changed = 0
    for s in songs:
        key = f"{s['group']}|{s['title']}"
        if key in newf:
            continue
        f = csv_forms.get(norm(s['title']))
        if not f:
            continue
        entry = {}
        if f.get('rows'):
            entry['rows'] = f['rows']
        if f.get('vocal'):
            entry['vocal'] = f['vocal']
        if f.get('note'):
            entry['note'] = f['note']
        if not entry:
            continue
        entry['official'] = False
        if old.get(key) != entry:
            changed += 1
        newf[key] = entry
    json.dump(newf, open(fp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    summary['formations_total'] = len(newf)
    summary['formations_updated'] = changed
    summary['formations_official_kept'] = kept_official
    # カップリング曲（選抜・全員）の振り分け: 歌唱人数と当時の在籍人数から判定
    def _pd(d):
        if not d:
            return None
        pp = d.replace('/', '-').split('-')
        return f"{pp[0]}-{int(pp[1]):02d}-{int(pp[2]):02d}" if len(pp) == 3 else None
    _rosters = {}
    for _fam, _fn in [('N', 'Nmember'), ('S', 'Smember'), ('H', 'Hmember')]:
        _rosters[_fam] = [(_pd(r['joindate']), _pd(r['graduatedate'])) for r in rows(_fn)]
    _FAM = {'乃木坂46': 'N', '欅坂46': 'S', '櫻坂46': 'S', 'けやき坂46': 'H', '日向坂46': 'H'}
    _ALL = {'W-KEYAKIZAKAの詩', '太陽は見上げる人を選ばない'}
    for s in songs:
        if s.get('type') != 'カップリング曲（選抜・全員）':
            continue
        if s['title'] in _ALL:
            s['type'] = 'カップリング曲（全員）'
            continue
        _f = csv_forms.get(norm(s['title'])) or {}
        _n = len([x for r in _f.get('rows', []) for x in r]) or len(_f.get('vocal', []))
        _r = sum(1 for j, g in _rosters[_FAM[s['group']]] if j and s['date'] and j <= s['date'] and (not g or g > s['date']))
        s['type'] = 'カップリング曲（全員）' if (_r and _n / _r >= 0.75) else 'カップリング曲（選抜）'
    json.dump(songs, open(sp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    mp = os.path.join(BASE, 'data/members.json')
    members = json.load(open(mp))
    mynames = {m['name'] for m in members}
    csv_members = {}
    for fn in ['Nmember', 'Smember', 'Hmember']:
        for r in rows(fn):
            csv_members[r['name1']] = r
    notes = []
    for name in csv_members:
        if name not in mynames:
            notes.append(f"名簿に未登録: {name}")
    for m in members:
        r = csv_members.get(m['name'])
        if r and bool(r.get('graduatedate')) != bool(m.get('graduated')):
            notes.append(f"卒業状態の差分: {m['name']} (CSV卒業日: {r.get('graduatedate') or 'なし'})")
    summary['member_notes'] = notes
    for m in members:
        m['centerSongs'] = [s['title'] for s in sorted(
            (s for s in songs if s.get('center') and m['name'] in s['center'].split('・')),
            key=lambda s: (s.get('date') or '', s.get('ord') or 0, s['title']))]
    json.dump(members, open(mp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return bool(added) or filled > 0 or changed > 0


MOBLOG = re.compile(r'https://[^"\'\s<>]+moblog[^"\'\s<>]+\.(?:jpg|jpeg|png)', re.I)

def fetch_json(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)

def extract_imgs(url):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'})
        with urllib.request.urlopen(req, timeout=25) as r:
            html = r.read().decode('utf-8', 'ignore')
        return extract_imgs_scoped(url, html)
    except Exception:
        return None

_MOBLOG_PAT = re.compile(r'(?:https://[^"\'\s<>]+)?/[^"\'\s<>]*moblog[^"\'\s<>]*\.(?:jpg|jpeg|png)', re.I)
_PRE_PAT = re.compile(r'/files/46/_pre/blog/[^"\'\s<>]+\.(?:jpg|jpeg|png)', re.I)
# 新しい写真配信形式（moblogでない）— blog_backfill.py 側と揃える
_IMAGES14_PAT = re.compile(r'/images/14/[0-9a-f]{3}/[0-9a-f]+(?:-\d+)?\.(?:jpg|jpeg|png)', re.I)
_IMAGES46_PAT = re.compile(r'/images/46/[0-9a-f]{3}/[0-9a-f]+(?:-\d+)?\.(?:jpg|jpeg|png)', re.I)
_NOGI_FILES_PAT = re.compile(r'/files/46/diary/[^\s"\'<>]+\.(?:jpg|jpeg|png)', re.I)
_FILES14_PAT = re.compile(r'/files/14/diary/[^\s"\'<>]+\.(?:jpg|jpeg|png)', re.I)

def _slice_div(html, open_idx):
    """open_idx の <div> の内側HTMLを、divの入れ子を数えて切り出す。（blog_backfill.py と同一）"""
    gt = html.find('>', open_idx)
    if gt < 0:
        return ''
    start = gt + 1
    depth = 1
    for m in re.finditer(r'<div\b|</div\s*>', html[start:]):
        if m.group(0).startswith('</'):
            depth -= 1
            if depth == 0:
                return html[start:start + m.start()]
        else:
            depth += 1
    return html[start:]


def _drop_div_by_class(html, frag):
    """class に frag を含む最も外側の <div> 要素を丸ごと取り除く（blog_backfill.py と同一）。"""
    m = re.search(r'<div[^>]*class="[^"]*' + re.escape(frag) + r'[^"]*"', html)
    if not m:
        return html
    open_idx = m.start()
    inner = _slice_div(html, open_idx)
    gt = html.find('>', open_idx)
    if gt < 0:
        return html
    inner_end = gt + 1 + len(inner)
    close = html.find('</div', inner_end)
    if close < 0:
        return html[:open_idx]
    close_end = html.find('>', close)
    if close_end < 0:
        return html[:open_idx]
    return html[:open_idx] + html[close_end + 1:]


def extract_imgs_scoped(url, html):
    """公式記事ページから、その記事自身の写真だけを抽出する。
    詳細ページには他記事の写真モジュールが含まれるため、グループごとに本文範囲へ限定する。
    乃木坂46: 最新記事モジュール(bd--ne)より前、moblog＋移行データ(_pre)の両方。
      ただし著者プロフィール(bd--prof)内の顔写真は記事の写真ではないので除去する
      （/images/46/ 形式で配信されるため、除去しないと写真として混入する）。
    櫻坂46: フッター(blog-foot)より前。写真は相対パスなので絶対化する。
    日向坂46: 本文コンテナ(c-blog-article__text)内に限定し、無ければ og:image。
    欅坂46: 記事コンテナ(keyaki-blog_single)から最新記事モジュール(box-txt)までの範囲に
      限定する。限定しないとモジュール内の他記事の写真が混入する。
    ※この関数は現在 update_blogs からは使われていない（blog_backfill 側が正）が、
      blog_backfill.py の同名関数と同一内容に保つ。"""
    from urllib.parse import urljoin
    html = html.replace('&amp;', '&')
    if 'nogizaka46.com' in url:
        cut = html.find('bd--ne')
        seg = html[:cut] if cut > 0 else html
        seg = _drop_div_by_class(seg, 'bd--prof')
        hits = []
        for pat in (_MOBLOG_PAT, _PRE_PAT, _IMAGES46_PAT, _NOGI_FILES_PAT):
            for m in pat.finditer(seg):
                hits.append((m.start(), m.group(0)))
        out = []
        for _, u0 in sorted(hits):
            u = urljoin(url, u0)
            if u not in out:
                out.append(u)
        return out
    if 'sakurazaka46.com' in url:
        cut = html.find('blog-foot')
        seg = html[:cut] if cut > 0 else html
        hits = []
        for pat in (_MOBLOG_PAT, _IMAGES14_PAT, _FILES14_PAT):
            for m in pat.finditer(seg):
                hits.append((m.start(), m.group(0)))
        out = []
        for _, u0 in sorted(hits):
            u = urljoin(url, u0)
            if u not in out:
                out.append(u)
        return out
    if 'hinatazaka46.com' in url:
        # 本文コンテナ内に限れば、その記事自身の写真だけを文書順に取得できる
        i = html.find('c-blog-article__text')
        if i >= 0:
            open_idx = html.rfind('<div', 0, i)
            if open_idx >= 0:
                seg = _slice_div(html, open_idx)
                hits = []
                for pat in (_MOBLOG_PAT, _IMAGES14_PAT, _FILES14_PAT):
                    for m in pat.finditer(seg):
                        hits.append((m.start(), m.group(0)))
                out = []
                for _, u0 in sorted(hits):
                    u = urljoin(url, u0)
                    if u not in out:
                        out.append(u)
                if out:
                    return out
        m = re.search(r'property="og:image" content="([^"]+)"', html)
        return [m.group(1)] if m else []
    if 'keyakizaka46.com' in url:
        # 記事コンテナ内だけに限定する（ページ全体を走査すると最新記事モジュールの
        # 他記事の写真が混入する。コンテナが無い古い形式では従来どおり全体を対象）
        i = html.find('keyaki-blog_single')
        seg = html
        if i >= 0:
            j = html.find('box-txt', i)
            seg = html[i:j] if j > i else html[i:]
        out = []
        for pat in (_MOBLOG_PAT, _IMAGES14_PAT, _FILES14_PAT):
            for m in pat.finditer(seg):
                u = urljoin(url, m.group(0))
                if u not in out:
                    out.append(u)
        return out
    out = []
    for pat in (_MOBLOG_PAT, _IMAGES14_PAT, _FILES14_PAT):
        for m in pat.finditer(html):
            u = urljoin(url, m.group(0))
            if u not in out:
                out.append(u)
    return out

def update_blogs(summary):
    import blog_backfill as bf
    idx, years, imgs = bf.load_store()
    by_id = {}
    for lst in years.values():
        for b in lst:
            by_id[b['id']] = b
    # 旧サイト『坂道日和』からの収集は終了した（2026-10-30 ユーザー判断：
    # 旧サイトは自動更新を停止済みで今後削除予定のため、取りに行かない。
    # 取り込み済みの記事・本文はサカミチア側のデータとして保持されている）。
    # 以後のブログ更新は、公式サイトからの新着チェックと過去分取り込みのみ。
    changed = False
    added = []
    dirty = set()
    if changed:
        bf.save_store(idx, years, imgs, dirty)
    summary['blogs_added'] = added
    summary['blogs_total'] = idx['total']
    # 公式サイトからの新着チェック（サカミチア独自取り込み）
    try:
        nres = bf.newest_pass()
        if nres['added']:
            changed = True
            summary['newest_added'] = len(nres['added'])
        if nres.get('fetch_errors'):
            summary['newest_fetch_errors'] = len(nres['fetch_errors'])
    except Exception as e:
        summary['newest_error'] = str(e)
    # 過去分の段階取り込み
    try:
        bfres = bf.run(budget_pages=120)
        if bfres['added']:
            changed = True
            summary['backfill_added'] = len(bfres['added'])
            summary['backfill_progress'] = bfres['progress']
            summary['backfill_complete'] = bfres['complete']
        if bfres.get('fetch_errors'):
            summary['backfill_fetch_errors'] = len(bfres['fetch_errors'])
    except Exception as e:
        summary['backfill_error'] = str(e)
    try:
        summary['blogs_total'] = json.load(open(os.path.join(BASE, 'data/blogs/index.json'), encoding='utf-8'))['total']
    except Exception:
        pass
    return changed

def build_zip():
    versions = []
    for fn in os.listdir(WS):
        m = re.match(r'sakamichia-pages-v(\d+)\.zip', fn)
        if m:
            versions.append(int(m.group(1)))
    nxt = (max(versions) + 1) if versions else 1
    zpath = os.path.join(WS, f'sakamichia-pages-v{nxt}.zip')
    with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
        for root, dirs, files in os.walk(BASE):
            dirs[:] = [d for d in dirs if d not in ('tools', '__pycache__')]
            for fn in files:
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, BASE)
                z.write(full, rel)
    return zpath

def main():
    # ブログストアの書き込み競合を避けるため、newest_check と共通のロックを取る
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import newest_check
    if not newest_check.acquire_lock(600):
        print(json.dumps({'error': 'store lock busy'}, ensure_ascii=False))
        return
    try:
        _main_inner()
    finally:
        newest_check.release_lock()

def _main_inner():
    fetch_all()
    summary = {}
    update_lives(summary)
    changed = update_songs_and_formations(summary)
    blog_changed = update_blogs(summary)
    has_changes = bool(summary.get('lives_added')) or changed or blog_changed
    summary['changed'] = has_changes
    if has_changes:
        if not os.environ.get('SAKAMICHIA_NO_ZIP'):
            summary['zip'] = build_zip()
    print(json.dumps(summary, ensure_ascii=False, indent=1))

if __name__ == '__main__':
    main()
