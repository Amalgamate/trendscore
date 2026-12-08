#!/usr/bin/env python3
"""
Parse harvested KICD curriculum design text into a structured catalogue.

Observed layout of the KICD designs (all grades, all learning areas):

  * A front-matter table "SUMMARY OF STRANDS AND SUB STRANDS" whose rows read
        <strand no> <strand title>        and      <sub no> <sub title> <lessons>
  * Body sections headed by a bare "STRAND <n>.0:" line, with the strand TITLE
    on the following line (the column header row sits between them).
  * Each sub-strand opens with "<n.m> <Title> (<k> Lessons)" — sometimes the
    page number is prefixed, e.g. "4 1.2 Addition (8 Lessons)".
  * Then bullet "Suggested Learning Experiences", then
    "By the end of the sub-strand, the learner should be able to:", then
    lettered outcomes "a) ...", "b) ...".

The Drive text layer is a flattened, column-interleaved stream, so parsing is
driven by these stable textual anchors rather than by layout positions.
"""
import json
import re
import sys
from pathlib import Path

TEXT_DIR = Path(sys.argv[1] if len(sys.argv) > 1 else 'text')
MANIFEST = json.loads(Path(sys.argv[2] if len(sys.argv) > 2 else 'manifest.json').read_text(encoding='utf-8'))

# Strand headings come in several shapes across the KICD library:
#   "STRAND 1.0:"            (number after the keyword)
#   "1 STRAND:"              (page number, then keyword, number implied)
#   "STRAND 1.0: LISTENING"  (title inline)
#   "8686 STRAND 1.0: ..."   (the doubled folio sometimes glues straight onto
#                             the keyword, with no separating space)
STRAND_HEAD = re.compile(
    r'^(?:\d{1,3}\s*){0,2}STRAND\s+(\d+)\.0\s*:?\s*(.*)$', re.I)
# "1 STRAND:" / "3 Strand" — the strand number is the leading page-ish number
# and the real title follows on the next "<n>.0 <Title>" row.
STRAND_HEAD_BARE = re.compile(r'^(\d{1,3})\s+STRAND\s*:?\s*$', re.I)
# "8 STRAND 2:" — number after the keyword but without the ".0".
STRAND_HEAD_SHORT = re.compile(
    r'^(?:\d{1,3}\s*){0,2}STRAND\s+(\d{1,2})\s*:?\s*(.*)$', re.I)
# Some designs (notably the English language design) use an unnumbered
# "STRAND: LISTENING AND SPEAKING" heading instead.
STRAND_HEAD_NAMED = re.compile(r'^STRAND\s*:\s*(.+)$', re.I)
# A sub-strand header always starts "<n.m> <Title>" and may be followed by a
# lesson count and then, when the PDF columns collapse, arbitrary body text.
# We match only the leading part and split the rest off afterwards.
SUB_START = re.compile(r'^(?:(\d{1,3})\s+)?(\d+)\.(\d+)\s+(.+)$', re.I)
# Language designs (English/Kiswahili) prefix the strand name and use a
# three-level number:
#     "2.1 Listening and Speaking 2.1.1 Pronunciation and Vocabulary (3 lessons)"
# i.e.  <theme>.<strand> <STRAND NAME> <theme>.<strand>.<sub> <SUB-STRAND TITLE>
# The sub-strand number may contain stray spaces ("12.2. 1 Intensive Reading"),
# so it is matched loosely and normalised afterwards.
SUB_START_LANG = re.compile(
    r'^(\d{1,2})\s*\.\s*(\d{1,2})\s+'
    r'([A-Za-z][A-Za-z&/\'\- ]*?)'
    r'\s+(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})'
    r'(?:\s*[.:]?\s+|\s+)(.*)$', re.I)
# A theme banner that introduces a numbered strand:
#     "2.0 FAMILY CELEBRATIONS SUGGESTED VOCABULARY: ..."
THEME_ROW = re.compile(r'^(\d{1,2})\.0\s+(.+)$')
LESSONS_INLINE = re.compile(r'\(\s*(\d+)\s*(?:\(\d+\s*)?Lessons?\s*\)', re.I)
# Kiswahili designs say "(Vipindi 2)" instead of "(2 Lessons)".
LESSONS_SW = re.compile(r'\(\s*(?:Vipindi|Vipindi\s+vya)\s*(\d+)\s*\)', re.I)
# Outcome markers: English "By the end of the Sub Strand, the learner should
# be able to:" and Kiswahili "Kufikia mwisho wa mada ndogo, mwanafunzi aweze:".
# The Pre-Primary designs use several spellings of the same marker, including
# typos ("sub-trand", "sub strand", "the learnershould"), so the phrase is
# matched loosely: "By the end of" + optional "sub/strand" words.
OUTCOME_START = re.compile(
    r'By\s+the\s+end\s+of\s*(?:the\s+)?(?:Sub\s*[-‑]?\s*(?:Strand|trand|tand)?|Strand)?'
    r'|Kufikia\s+mwisho\s+wa\s+mada\s+ndogo', re.I)
OUTCOME_LETTER = re.compile(r'^([a-z])\)\s*(.+)$')


def page_blocks(text):
    """Split harvested text into (page_no, page_text) chunks.

    The Drive text layer wraps the page marker across lines ("Page\\n/\\n70"),
    so collapse the document to a single space-joined stream first.
    """
    flat = re.sub(r'\s*\n\s*', ' ', text)
    flat = re.sub(r'[ \t]+', ' ', flat)
    parts = re.split(r'Page (\d+) of (\d+)', flat)
    out = []
    for i in range(1, len(parts), 3):
        try:
            out.append((int(parts[i]), parts[i + 2]))
        except ValueError:
            continue
    return out


def clean_lines(block):
    """Split a flattened page into logical lines.

    Boundaries are driven by sentence endings and by the list markers KICD uses
    ("a) ", "1.1 ", "\\u2022 ").

    A dotted number such as "2.1.1" inside a language scheme-of-work row is
    NOT a line break: those rows are
        "2.1 Listening and Speaking 2.1.1 Pronunciation and Vocabulary (3 lessons)"
    and must stay on one line.

    A trailing dot after the sub-strand number ("... Sports 1.1. Roles of")
    is normalised to "1.1 Roles of" so the row can be split normally.
    """
    s = re.sub(r'(?:(?<=\s)|^)([a-z]\))(?=\s)', r'\n\1', block)
    # "1.1." -> "1.1 " (the design sometimes punctuates the sub-strand number).
    s = re.sub(r'(?:(?<=\s)|^)(\d{1,2}\.\d{1,2})\.(?=\s|[A-Z])', r'\1 ', s)
    # The outcome marker runs straight into the first lettered outcome
    # ("... the learner should be able to: a) ..."), so break after it.
    s = re.sub(
        r'(By the end of the\s+Sub(?:\s*[-‑]?\s*Strand)?[^a-z]{0,20}?'
        r'|Kufikia\s+mwisho\s+wa\s+mada\s+ndogo[^a-z]{0,20}?)(?=\s*[a-z]\))',
        r'\1\n', s, flags=re.I)
    # Only split on "<n>.<m>" when it is NOT followed by another ".<d>".
    s = re.sub(r'(?:(?<=\s)|^)(\d+\.\d+)(?!\.\d)(?=\s)', r'\n\1', s)
    # Upper-primary Kiswahili wraps a row key across two lines: the theme/strand
    # key ("5.4") ends one line and its three-level key ("5.4.1 Matumizi") opens
    # the next. Rejoin them so the row keeps a title instead of parsing blank.
    s = re.sub(r'(\d{1,2}\.\d{1,2})\s+(?=\d{1,2}\.\d{1,2}\.\d{1,2}\b)', r'\1 ', s)
    s = re.sub(r'(?:(?<=\s)|^)([•\-])(?=\s)', r'\n\1', s)
    s = re.sub(r'(?<=[.:;])\s+(?=[A-Z(\u2022])', '\n', s)

    lines = [re.sub(r'\s+', ' ', ln).strip() for ln in s.split('\n')]
    return [ln for ln in lines if ln]


def find_lessons(rest):
    """Return (lessons, title_part) splitting off the lesson count if present.

    Handles the English "(3 Lessons)" form and the Kiswahili "(Vipindi 2)".
    """
    for rx in (LESSONS_INLINE, LESSONS_SW):
        lm = rx.search(rest)
        if lm:
            return int(lm.group(1)), rest[:lm.start()].strip()
    return None, rest.strip()


def is_column_header(line):
    """True for the repeated table header row that separates sub-strand blocks."""
    low = line.lower()
    return ('specific learning outcome' in low
            and ('suggested learning experience' in low or 'suggested key' in low))


def strand_title_from(lines, i, strand_no):
    """Find the strand title that follows the "STRAND n.0:" heading.

    Layouts that occur in the KICD designs:
      A) "<page> STRAND 1.0:" then "NUMBERS Strand Sub-Strand Specific ..."
      B) the strand title on its own line, e.g. "LISTENING AND SPEAKING Theme 1."
         (language designs use a running page header, so it repeats per page)
      C) the title carried on the same line, e.g.
         "STRAND 1.0: LISTENING AND SPEAKING"

    A table-of-contents entry can also match, so dotted-leader lines are
    rejected and the body's own "<n.0> <Title>" row wins when present.
    """
    m = STRAND_HEAD.match(lines[i][1])
    inline = (m.group(2) or '').strip() if m else ''
    if inline and '....' not in inline:
        return inline.title()

    # Prefer the strand's own summary row "<n.0> <Title>" that sits just
    # below the heading in the detail body.
    for j in range(i + 1, min(i + 6, len(lines))):
        cand = lines[j][1].strip()
        if '....' in cand:
            continue
        m2 = re.match(r'^(\d+)\.0\s+(.+)$', cand)
        if m2 and int(m2.group(1)) == strand_no:
            t = re.split(r'\s+Strand\s+Sub-?\s?Strand\b', m2.group(2), flags=re.I)[0]
            return t.strip().title()

    for j in range(i + 1, min(i + 3, len(lines))):
        cand = lines[j][1].strip()
        if not cand or '....' in cand:
            continue
        # "NUMBERS Strand Sub-Strand Specific Learning Outcomes ..." -> "NUMBERS"
        m2 = re.match(r'^([A-Za-z][A-Za-z &\'\-/]+?)\s+Strand\s+Sub-?\s?Strand\b', cand, re.I)
        if m2:
            return m2.group(1).strip().title()
        # Language designs: the strand title sits alone on its own line,
        # sometimes followed by "Theme <n>.".
        m2 = re.match(r'^([A-Z][A-Z &\'\-/]{3,}?)(?:\s+Theme\s+\d+\.?)?$', cand)
        if m2:
            return m2.group(1).strip().title()
    return None


# Assessment-method grid rows that follow the outcomes column in the
# Kiswahili scheme-of-work designs. They are teaching/assessment notes, not
# learning outcomes.
_ASSESSMENT_ROW = re.compile(
    r'Kumakinikia|Wanafunzi\s+(?:wanatathminiana|kufanyiana\s+tathmini)'
    r'|Kazi\s+mradi|Potifolio|Shajara|Mijadala\s+kuhusu\s+vidokezo'
    r'|Kutambua\s+k\.?m\.?|Kuambatanisha|Kujaza\s+(?:nafasi|mapengo|fumbo)'
    r'|Kutunga\s+sentensi|Kujibu\s+maswali|Mazungumzo\s*$', re.I)


def _is_assessment_row(line):
    """True for a scheme-of-work assessment/activity row, not an outcome."""
    return bool(_ASSESSMENT_ROW.search(line))


def extract_outcomes(lines, start_idx):
    """Pull lettered learning outcomes out of a sub-strand block.

    `start_idx` may be -1, meaning the marker itself is on the header line
    that preceded `lines`; the tail of that header is then scanned first.
    """
    outcomes = []
    in_block = False
    buf = ''

    def flush():
        nonlocal buf
        if buf:
            # The outcomes column is followed by "Suggested Learning
            # Experiences", "Core Competencies", "Values" and "Link to other
            # learning areas". When the PDF collapses columns the last outcome
            # runs straight into that next column, so cut at the first marker.
            t = re.split(
                r'\s*(?:The learner is guided to:?'
                r'|Core [Cc]ompetenc\w*\s*(?:to be developed)?:?'
                r'|Pertinent and Contemporary Issues'
                r'|Link to other learning areas'
                r'|Suggested (?:Learning )?Experiences?:?'
                r'|Key Inquiry Question|Values:)',
                buf, maxsplit=1)[0]
            t = re.sub(r'\s+', ' ', t).strip(' ,;.')
            if len(t) > 8:
                outcomes.append(t)
            buf = ''

    if start_idx < 0:
        # Marker was on the header line; outcomes begin on the next line.
        in_block = True
        scan = lines
    else:
        scan = lines[start_idx:]

    for ln in scan:
        if OUTCOME_START.search(ln):
            in_block = True
            continue
        if not in_block:
            continue
        m = OUTCOME_LETTER.match(ln)
        if m:
            flush()
            buf = m.group(2)
            continue
        if SUB_START.match(ln) or STRAND_HEAD.match(ln):
            break
        # The Kiswahili designs continue past the lettered outcomes with the
        # assessment-method grid ("Kumakinikia jinsi mwanafunzi anavyotumia
        # lugha ...", "Wanafunzi wanatathminiana", "Kazi mradi", "Shajara ...").
        # Those rows are not outcomes; stop as soon as one appears.
        if _is_assessment_row(ln):
            break
        if re.match(r'^[A-Z][A-Z \-&]{6,}$', ln):     # a new all-caps section header
            break
        if buf:
            if buf.endswith(('.', ';')):
                flush()
            else:
                buf += ' ' + ln
    flush()
    return outcomes


# Two lower-primary families mark their per-grade sections differently.
#
#  (a) English packs the grade into a running page header:
#        "82 ENGLISH LANGUAGE ACTIVITIES CURRICULUM DESIGN GRADE 2"
#  (b) Every other learning area opens each grade with a title block at the
#      top of a fresh page:
#        "MATHEMATICAL ACTIVITIES GRADE 1" / "KISWAHILI MAZOEZI YA LUGHA GREDI YA 1"
#
# Both are matched against the *start* of a page only, so a stray in-body
# mention ("builds on ... Grade 1") cannot create a false section boundary.
# Each page opens with its printed folio ("1", "ix", "82"), sometimes doubled
# because the text layer carries both the PDF page number and the printed one
# ("42 42 CREATIVE ACTIVITIES GRADE 2"), so allow up to two short leading
# tokens before the title.
_LEAD = r'^\s*(?:(?:[ivxlc]{1,6}|\d{1,4})\s+){0,2}'
GRADE_MARK_RUNNING = re.compile(_LEAD + r'CURRICULUM\s+DESIGN\s+GRADE\s+([123])\b', re.I)
GRADE_MARK_TITLE_EN = re.compile(_LEAD + r'([A-Z][A-Z &/\'\-]{4,60}?)\s+GRADE\s+([123])\b')
GRADE_MARK_TITLE_SW = re.compile(_LEAD + r'([A-Z][A-Z ]{4,60}?)\s+GREDI\s+YA\s+([123])\b')


def split_by_grade(text, only=None):
    """Split a combined Grades 1-3 design into one document per grade.

    Everything after a grade marker belongs to that grade until the next one.
    ``only`` restricts the result to one learning area: the Creative Activities
    and Indigenous Languages PDFs are a single book containing *both* learning
    areas, each with its own Grade 1/2/3 run, so without a filter the two
    sections would interleave.

    Returns [(grade_label, text)]; an empty list means the document is not a
    combined design (or has only one grade section) and should be kept whole.
    """
    pages = page_blocks(text)
    if not pages:
        return []

    marks = []          # (page_index, grade_number)
    for idx, (_pno, ptext) in enumerate(pages):
        head = ptext.strip()[:120]
        m = GRADE_MARK_RUNNING.search(head) or GRADE_MARK_TITLE_EN.search(head) \
            or GRADE_MARK_TITLE_SW.search(head)
        if not m:
            continue
        g = int(m.group(m.lastindex))
        if only:
            # The learning-area name sits in the group before the grade number
            # for the title styles; the running-header style has no name.
            name = m.group(m.lastindex - 1) if m.lastindex > 1 else None
            if name and only.lower().split()[0] not in name.lower():
                continue
        # Only accept the first page of each grade's section: running headers
        # repeat on every later page of the same section.
        if not marks or marks[-1][1] != g:
            marks.append((idx, g))

    if len(marks) < 2:
        return []

    out = []
    for n, (start, g) in enumerate(marks):
        end = marks[n + 1][0] if n + 1 < len(marks) else len(pages)
        chunk = ' '.join(
            f'Page {pages[i][0]} of {len(pages)} {pages[i][1]}'
            for i in range(start, end)
        )
        out.append((f'GRADE_{g}', chunk))
    return out


def split_by_learning_area(text):
    """Split a Pre-Primary design into one chunk per learning area.

    The PP1/PP2 books bundle every activity area in one PDF, each opening on a
    fresh page with a bare "<folio> <LEARNING AREA NAME>" banner, e.g.

        1 LANGUAGE ACTIVITIES
        92 MATHEMATICAL ACTIVITIES
        188 CHRISTIAN RELIGIOUS EDUCATION ACTIVITIES

    The printed folio is sometimes set in a symbol font, so it decodes as
    garbage ("ϭ", "ς"), which is why the leading token is matched loosely.
    Returns [(learning_area_name, text)] or [] when fewer than two areas are
    found.
    """
    pages = page_blocks(text)
    if not pages:
        return []

    marks = []          # (page_index, learning_area_name)
    for idx, (_pno, ptext) in enumerate(pages):
        head = ptext.strip()[:80]
        # A banner is a short page whose text is essentially just the learning
        # area name, optionally preceded by one or two folio tokens (which may
        # decode as symbol-font garbage). Anything longer is body prose.
        if len(head) > 60:
            continue
        m = re.match(
            r'^(?:(?:\d{1,3}|[^\sA-Za-z]{1,6}|[ϭϮϯϰϱϲϳϴϽϾρρεκςΘεdžŝŝŝǀ]{1,6})\s*){0,3}'
            r'([A-Z][A-Z &/\'\-]{5,60}?)'
            r'\s*$', head)
        if not m:
            continue
        name = m.group(1).strip()
        # Must look like a learning-area banner, not a stray all-caps line.
        if not re.search(r'ACTIVITIES|EDUCATION|LANGUAGES?$|MATHEMATICS|SCIENCE', name):
            continue
        if not marks or marks[-1][1] != name:
            marks.append((idx, name))

    if len(marks) < 2:
        return []

    out = []
    for n, (start, name) in enumerate(marks):
        end = marks[n + 1][0] if n + 1 < len(marks) else len(pages)
        chunk = ' '.join(
            f'Page {pages[i][0]} of {len(pages)} {pages[i][1]}'
            for i in range(start, end)
        )
        out.append((name, chunk))
    return out


def _merge_grade_parts(parts):
    """Fold repeated grade labels from one document into a single chunk.

    A document that runs Grade 1 twice (two learning areas in one book) yields
    two ('GRADE_1', text) entries; concatenating them keeps one catalogue entry
    per grade while preserving both sections' strands.
    """
    merged = {}
    order = []
    for grade_label, chunk in parts:
        if grade_label not in merged:
            merged[grade_label] = []
            order.append(grade_label)
        merged[grade_label].append(chunk)
    return [(g, ' '.join(merged[g])) for g in order]


def parse_design(text):
    """Extract strands / sub-strands / outcomes from one design document.

    Two document families exist in the KICD library:

    A) "Strand design" documents (Mathematics, Science, Social Studies, ...):
           STRAND 1.0:
           NUMBERS Strand Sub-Strand Specific Learning Outcomes ...
           1.1 Whole Numbers (10 Lessons)
           ... By the end of the sub-strand, the learner should be able to: ...

    B) "Language design" documents (English, Kiswahili, Arabic, French, ...):
       the strand is named rather than numbered, and sub-strands are keyed
       by a three-level number inside a scheme-of-work:
           3.4 Writing 3.4.1 Mechanics of Writing: (3 lessons)
           ... By the end of the Sub Strand, the learner should be able to: ...
    """
    pages = page_blocks(text)
    logical = []
    # The front-matter summary table can run over onto a second page, so the
    # "skip" state persists until a page actually opens the body.
    in_summary = False
    for pno, ptext in pages:
        # Stop at the appendices. These grids repeat every strand/sub-strand
        # number with different titles and no outcomes, so they would appear as
        # phantom duplicates. Two heading shapes exist:
        #   "APPENDIX 1: SUGGESTED ASSESSMENT METHODS ..."  (most designs)
        #   "LISTOF SUGGESTED ASSESSMENT METHODS, LEARNING RESOURCES, AND
        #    NON-FORMAL ACTIVITIES"                         (Creative Activities)
        # The table of contents also lists these headings (with dotted leaders),
        # so only a non-TOC page ends the body.
        is_appendix = re.search(r'APPENDIX\s*\d*\s*:', ptext, re.I) or \
            re.search(r'LIST\s*OF\s+SUGGESTED\s+ASSESSMENT\s+METHODS', ptext, re.I)
        if is_appendix and not re.search(r'\.{4,}', ptext):
            break
        # Front-matter "SUMMARY OF STRANDS AND SUB STRANDS" tables list every
        # strand/sub-strand number with a lesson count but no outcomes. Left in,
        # they surface as outcome-less phantom duplicates ahead of the real body
        # (and a summary that spills onto the next page would leak into the
        # following grade's section when a combined design is split).
        #
        # The skip lasts only as long as the table itself: the summary rows are
        # short ("1.1 Jumping 14") and always sit on the opening pages, whereas
        # the body is preceded by prose (ESSENCE STATEMENT / GENERAL LEARNING
        # OUTCOMES) or a real strand heading. Bail out on either so designs
        # without a "STRAND n.0" heading are not swallowed whole.
        if re.search(r'SUMMARY\s+OF\s+STRANDS', ptext, re.I) and not re.search(r'\.{4,}', ptext):
            in_summary = True
            continue
        if in_summary:
            body_signal = (
                re.search(r'STRAND\s*:?\s*\d', ptext, re.I)
                or re.search(r'STRAND\s+\d+\s*\.\s*0', ptext, re.I)
                or re.search(r'ESSENCE\s+STATEMENT', ptext, re.I)
                or re.search(r'GENERAL\s+LEARNING\s+OUTCOMES', ptext, re.I)
                or re.search(r'By the end of the\s+Sub', ptext, re.I)
            )
            if body_signal:
                in_summary = False
            else:
                continue
        for ln in clean_lines(ptext):
            logical.append((pno, ln))

    lines = [ln for _, ln in logical]
    pages_of = [p for p, _ in logical]

    strands = []
    by_number = {}

    # --- locate strand headings -------------------------------------------
    # family A: numbered "STRAND n.0:";  family B: named "STRAND: NAME"
    headings = []      # (index, number_or_None, title_or_None)
    for i, ln in enumerate(lines):
        m = STRAND_HEAD.match(ln)
        if m:
            headings.append((i, int(m.group(1)), m.group(2).strip()))
            continue
        mn = STRAND_HEAD_NAMED.match(ln)
        if mn:
            headings.append((i, None, mn.group(1).strip()))
            continue
        # "1 STRAND:" — the number is a page marker; the strand number and
        # title come from the "<n>.0 <Title>" row a line or two below.
        mb = STRAND_HEAD_BARE.match(ln)
        if mb:
            for j in range(i + 1, min(i + 4, len(lines))):
                m2 = re.match(r'^(\d{1,2})\.0\s+([A-Za-z].*)$', lines[j])
                if m2:
                    headings.append((i, int(m2.group(1)), m2.group(2).strip()))
                    break
            continue
        # "8 STRAND 2:" — number present but no ".0".
        ms = STRAND_HEAD_SHORT.match(ln)
        if ms:
            headings.append((i, int(ms.group(1)), ms.group(2).strip()))

    if not headings:
        # Family A': some designs (CRE, IRE, Creative Arts, Kiswahili G6) drop
        # the literal "STRAND" keyword and open each strand with a bare
        # "<n>.0 <Title>" row directly under the table header, e.g.
        #     "1.0 Creation"
        #     "1.0 VIUNGO VYA MWILI VYA NDANI Mada Mada Ndogo Matokeo ..."  <- fused
        # The table of contents repeats the same shape, so only rows that sit
        # in the body (i.e. after the last front-matter marker) are taken.
        for i, ln in enumerate(lines):
            if re.search(r'\.{4,}', ln):          # TOC dotted leader
                continue
            m = re.match(r'^(\d{1,2})\.0\s+(.+)$', ln)
            if not m:
                continue
            title = m.group(2).strip()
            # Strip a fused column-header row so only the strand name remains.
            title = re.split(
                r'\s+(?=(?:Mada|Strand|Sub|Specific|Suggested)\b)', title, maxsplit=1)[0].strip()
            if 'Specific Learning Outcome' in title or len(title) > 70:
                continue
            if not title or not re.match(r'^[A-Za-z\u00C0-\u024F]', title):
                continue
            headings.append((i, int(m.group(1)), title))

    if not headings:
        # Family B documents may have no strand heading at all (the English
        # design presents only scheme-of-work rows), so try the language
        # parser directly.
        return parse_language_design(logical, [])

    if any(h[1] is None for h in headings):
        return parse_language_design(logical, headings)
    return parse_strand_design(logical, headings)


def parse_strand_design(logical, headings):
    """Family A: numbered strands."""
    lines = [ln for _, ln in logical]
    pages_of = [p for p, _ in logical]
    strands = []
    by_number = {}

    for i, strand_no, inline_title in headings:
        title = strand_title_from(logical, i, strand_no) or inline_title or f'Strand {strand_no}'
        existing = by_number.get(strand_no)
        if existing is None:
            current = {
                'number': strand_no,
                'title': re.sub(r'\s+', ' ', title).strip(),
                'page': pages_of[i],
                'subStrands': [],
            }
            by_number[strand_no] = current
            strands.append(current)
        else:
            current = existing
            if not current.get('title') and title:
                current['title'] = re.sub(r'\s+', ' ', title).strip()

        # Body runs up to a heading for a DIFFERENT strand.
        j = i + 1
        body = []
        while j < len(lines):
            m2 = STRAND_HEAD.match(lines[j])
            if m2 and int(m2.group(1)) != strand_no:
                break
            if STRAND_HEAD_BARE.match(lines[j]):
                break
            ms = STRAND_HEAD_SHORT.match(lines[j])
            if ms and int(ms.group(1)) != strand_no:
                break
            body.append((pages_of[j], lines[j]))
            j += 1

        blines = [b[1] for b in body]
        bpages = [b[0] for b in body]
        subs = []
        for k, bl in enumerate(blines):
            # The strand's own summary row ("1.0 Numbers") is not a sub-strand.
            if re.match(r'^(\d+)\.0\s+(.+)$', bl):
                continue
            sm = SUB_START.match(bl)
            if not sm:
                continue
            _pagenum, snum, sub_no, rest = sm.groups()
            if int(snum) != strand_no:
                continue
            # Upper-primary Kiswahili repeats the whole row key inline:
            #     "1.1 Kusikiliza na Kuzungumza 1.1.1 Matamshi Bora ... (Vipindi 2)"
            # The strand name is redundant (it is the parent) and the second
            # number is the sub-strand's own key, so drop both. Some rows put
            # the title *before* the sub-key instead ("5.4 Sarufi 5.4.1. ..."),
            # so only strip the strand name when the sub-key follows it.
            km = re.match(r'^([A-Za-z][A-Za-z ]{2,40}?)\s+(\d{1,2}\.\d{1,2}\.\d{1,2})\.?\s*(.*)$', rest)
            if km:
                rest = km.group(3) if km.group(3).strip() else km.group(1)
            rest = re.sub(r'^\d{1,2}\.\d{1,2}\.\d{1,2}\.?\s*', '', rest)
            # "1.1 Self-awareness 2 lessons By the end of the sub-strand ..."
            # (CRE/IRE style: the lesson count trails the title as a bare
            # number followed by the word "lessons"), or "(3 Lessons)" /
            # "(Vipindi 2)".
            bm = re.search(r'\s(\d{1,3})\s+lessons?\b\s*', rest, re.I)
            if bm:
                lessons = int(bm.group(1))
                rest = (rest[:bm.start()] + ' ' + rest[bm.end():]).strip()
            else:
                lessons, rest = find_lessons(rest)

            if lessons is None:
                tm = re.match(r'^(.*?)\s+(\d{1,3})$', rest)
                if tm:
                    rest = tm.group(1).strip()
                    lessons = int(tm.group(2))

            title_part = re.split(
                r'\s+(?=By\s+the\s+end\s+of\s*(?:the\s+)?'
                r'(?:sub?\s*[-‑]?\s*(?:strand|trand|tand)?|strand)?'
                r'|Kufikia\s+mwisho\s+wa\s+mada\s+ndogo|●\s)', rest, flags=re.I)[0].strip()
            # Some designs (Creative Activities) print the Resources column
            # immediately after the title, so the first bullet swallows a
            # whole list of teaching aids ("... ● Oral tests ● Aural tests").
            # A real sub-strand title is short and never contains a bullet.
            title_part = re.split(r'\s*●', title_part)[0]
            title_part = re.sub(r'\s+\d{1,3}\s*$', '', title_part).strip(' .:')
            if len(title_part) > 80:
                # Cut at the last sensible word boundary rather than shipping a
                # truncated sentence fragment.
                cut = title_part[:80].rsplit(' ', 1)[0]
                title_part = cut.rstrip(' ,;:')

            sub = {
                'number': f'{snum}.{sub_no}',
                'title': re.sub(r'\s+', ' ', title_part),
                'lessons': lessons,
                'page': bpages[k],
                'outcomes': [],
                'suggestedExperiences': [],
            }

            nxt = len(blines)
            for k2 in range(k + 1, len(blines)):
                if SUB_START.match(blines[k2]) or STRAND_HEAD.match(blines[k2]):
                    nxt = k2
                    break
            chunk = blines[k + 1:nxt]
            oi = next((c for c, x in enumerate(chunk) if OUTCOME_START.search(x)), None)
            if oi is None and OUTCOME_START.search(bl):
                oi = -1
            if oi is not None:
                sub['outcomes'] = extract_outcomes(chunk, oi)
                if oi >= 0:
                    sub['suggestedExperiences'] = [
                        e.lstrip('•- ').strip() for e in chunk[:oi]
                        if e.startswith(('•', '-')) and len(e) > 8
                    ][:6]
            subs.append(sub)

        current['subStrands'] = merge_substrands(current['subStrands'], subs)

    return [s for s in strands if s['subStrands']]


def parse_language_design(logical, headings):
    """Family B: language designs (named strands, three-level sub-strand keys).

    The English/Kiswahili designs present a scheme of work where each row is

        <theme>.<strand> <STRAND NAME> <theme>.<strand>.<sub> <SUB-STRAND TITLE>

    e.g. "2.1 Listening and Speaking 2.1.1 Pronunciation and Vocabulary
    (3 lessons)". The *theme* number is carried by a banner row
    "2.0 FAMILY CELEBRATIONS SUGGESTED VOCABULARY: ...", so it is tracked as
    the strand's parent theme and kept as provenance, while the strand itself
    is keyed by its name (the four canonical strands of the language designs
    are Listening and Speaking, Reading, Grammar in Use, Writing).

    Numbering is normalised to <strand>.<sub> so it lines up with the
    numbered designs used by the other learning areas.
    """
    lines = [ln for _, ln in logical]
    pages_of = [p for p, _ in logical]

    # Theme banners, in document order: (line_index, theme_no, theme_title).
    themes = []
    for i, ln in enumerate(lines):
        m = THEME_ROW.match(ln)
        if not m:
            continue
        tno, ttitle = int(m.group(1)), m.group(2)
        ttitle = re.split(
            r'\s+(?=SUGGESTED|SPECIFIC|STRAND|Theme\s|Mada\b)',
            ttitle, flags=re.I)[0]
        ttitle = ttitle.strip(' .:')
        if not ttitle or ttitle.isdigit():
            continue
        # Reject the flattened table-header row that follows the theme banner.
        if 'Specific Learning Outcome' in ttitle or 'Matokeo Maalum' in ttitle:
            continue
        themes.append((i, tno, ttitle.title() if ttitle.isupper() else ttitle))

    def theme_at(idx):
        best = None
        for ti, tno, ttitle in themes:
            if ti <= idx:
                best = (tno, ttitle)
            else:
                break
        return best

    rows = []
    for i, ln in enumerate(lines):
        m = SUB_START_LANG.match(ln)
        if not m:
            continue
        trow, srow, sname, tcol, scol, sub_col, rest = m.groups()
        rows.append((i, int(trow), int(srow), int(sub_col), sname.strip(), rest))

    strands = []
    by_key = {}

    for i, theme_no, strand_key, sub_no, sname, rest in rows:
        # The language designs repeat the four canonical strand names under
        # every theme, so the strand identity is (theme, strand name) — keying
        # on the name alone would collapse all 12 themes into 4 strands.
        canonical = _canonical_strand(sname)
        key = (theme_no, canonical)
        strand = by_key.get(key)
        if strand is None:
            theme = theme_at(i)
            strand = {
                'number': strand_key,
                'title': canonical,
                'themeNumber': theme_no,
                'theme': theme[1] if theme else None,
                'page': pages_of[i],
                'subStrands': [],
            }
            by_key[key] = strand
            strands.append(strand)

        lessons, title_part = find_lessons(rest)
        title_part = re.split(
            r'\s+(?=By the end of the\s+Sub(?:\s*[-‑]?\s*Strand)?'
            r'|Kufikia\s+mwisho\s+wa\s+mada\s+ndogo|•\s)', title_part)[0].strip()
        title_part = title_part.rstrip(':').strip(' .')

        sub = {
            'number': f'{strand_key}.{sub_no}',
            'title': re.sub(r'\s+', ' ', title_part),
            'lessons': lessons,
            'page': pages_of[i],
            'outcomes': [],
            'suggestedExperiences': [],
        }

        # Outcomes follow the header, but the block must stop at the next
        # sub-strand row — otherwise one row's outcomes leak into the next
        # (each language sub-strand occupies roughly a whole page).
        end = i + 1
        while end < len(lines) and end < i + 70:
            nxt = lines[end]
            if SUB_START_LANG.match(nxt) or SUB_START.match(nxt) or STRAND_HEAD.match(nxt):
                break
            end += 1
        chunk = lines[i + 1:end]
        oi = next((c for c, x in enumerate(chunk) if OUTCOME_START.search(x)), None)
        if oi is None and OUTCOME_START.search(lines[i]):
            # The marker was folded onto the row header itself
            # ("... (3 lessons) By the end of the Sub Strand, the learner ...").
            oi = -1
        if oi is not None:
            sub['outcomes'] = extract_outcomes(chunk, oi)
            sub['suggestedExperiences'] = [
                e.lstrip('•- ').strip() for e in chunk[:oi if oi >= 0 else len(chunk)]
                if e.startswith(('•', '-')) and len(e) > 8
            ][:6]
        strand.setdefault('_rows', []).append(sub)

    # Merge once per strand: duplicates can only be recognised when every row
    # of the strand is on the table at the same time.
    for s in strands:
        s['subStrands'] = merge_substrands(s.pop('_rows', []), [])

    return [s for s in strands if s['subStrands']]


# The language designs reuse a small set of strand names, but the harvested
# text is inconsistent ("Grammar in use", "Grammar in uses", "LISTENING AND
# SPEAKING"), so rows are folded onto canonical spellings.
_STRAND_CANON = {
    'listening and speaking': 'Listening and Speaking',
    'listening & speaking': 'Listening and Speaking',
    'speaking and listening': 'Listening and Speaking',
    'reading': 'Reading',
    'grammar in use': 'Grammar in Use',
    'grammar in uses': 'Grammar in Use',
    'grammar': 'Grammar in Use',
    'writing': 'Writing',
    # Kiswahili designs
    'kusikiliza na kuzungumza': 'Kusikiliza na Kuzungumza',
    'kusoma': 'Kusoma',
    'kuandika': 'Kuandika',
    'sarufi': 'Sarufi',
}


def _canonical_strand(name):
    key = re.sub(r'\s+', ' ', name).strip().lower()
    return _STRAND_CANON.get(key, name.title())


def merge_substrands(existing, incoming):
    """Collapse a strand's sub-strand rows into one row per real sub-strand.

    A design often lists each sub-strand twice: once in a front "scheme of
    work" summary table (title only) and once in the detail block (title,
    lesson count, outcomes). Both must fold into a single row.

    Some designs also reuse the same <strand>.<sub> number for several
    genuinely different sub-strands (Kiswahili Sarufi 1.4 is Nomino, Vitenzi
    and Vivumishi). Those are kept apart and given a letter suffix
    (1.4a, 1.4b, ...) so each stays selectable instead of being dropped.
    """
    rows = list(existing) + list(incoming)

    def key_of(s):
        m = re.match(r'^(\d+)\.(\d+)', s['number'])
        return f'{int(m.group(1))}.{int(m.group(2))}' if m else s['number']

    # Group by base number, then by title identity within that number.
    grouped = {}
    for s in rows:
        grouped.setdefault(key_of(s), []).append(s)

    finals = []
    for base, group in grouped.items():
        buckets = []            # list of merged rows for this base number
        for s in group:
            hit = next((b for b in buckets if _same_substrand(b, s)), None)
            if hit is None:
                buckets.append(dict(s))
                continue
            # Keep the richest representation of the same sub-strand.
            if len(s['outcomes']) > len(hit['outcomes']):
                hit['outcomes'] = s['outcomes']
            if len(s['suggestedExperiences']) > len(hit['suggestedExperiences']):
                hit['suggestedExperiences'] = s['suggestedExperiences']
            if hit['lessons'] is None and s['lessons'] is not None:
                hit['lessons'] = s['lessons']
            if len(s['title'] or '') > len(hit['title'] or ''):
                hit['title'] = s['title']
            if s['page'] and not hit.get('page'):
                hit['page'] = s['page']

        for n, b in enumerate(buckets):
            b['number'] = base if n == 0 else f'{base}{chr(ord("a") + n - 1)}'
            finals.append(b)

    def sort_key(s):
        m = re.match(r'^(\d+)\.(\d+)([a-z]?)$', s['number'])
        if not m:
            return (99, 99, '')
        return (int(m.group(1)), int(m.group(2)), m.group(3))

    return sorted(finals, key=sort_key)


def _same_substrand(a, b):
    """True when two rows describe the same sub-strand.

    The summary table and the detail block often word the title slightly
    differently ("Hadith on Prophet Muhammad as model of character" vs
    "Hadith of Prophet Muhammad (S.A.W.) as a model of good character"), so
    the comparison is on significant-word overlap rather than exact text.
    """
    ta = _sig_words(a['title'])
    tb = _sig_words(b['title'])
    if not ta or not tb:
        return True
    if ta == tb:
        return True
    shared = ta & tb
    if not shared:
        return False
    # Jaccard-style: most of the shorter title's words must reappear.
    return len(shared) / min(len(ta), len(tb)) >= 0.6


_STOPWORDS = {
    'the', 'a', 'an', 'of', 'on', 'in', 'and', 'for', 'to', 'with', 'as',
    'by', 'at', 'from', 'his', 'her', 'its', 'their', 's', 'wa', 'ya', 'na',
}


def _sig_words(title):
    """Significant lowercase words of a sub-strand title."""
    words = re.findall(r"[a-z0-9']+", (title or '').lower())
    return {w for w in words if w not in _STOPWORDS and len(w) > 2}


# Pre-Primary books title their sections in all caps ("CHRISTIAN RELIGIOUS
# EDUCATION ACTIVITIES"); normalise to the spelling used elsewhere in the
# catalogue so the same learning area is not duplicated across grades.
_LA_CANON = {
    'language activities': 'Language Activities',
    'mathematical activities': 'Mathematical Activities',
    'mathematics': 'Mathematical Activities',
    'creative activities': 'Creative Activities',
    'environmental activities': 'Environmental Activities',
    'christian religious education activities': 'Christian Religious Education',
    'christian religious education': 'Christian Religious Education',
    'hindu religious education': 'Hindu Religious Education',
    'islamic religious education': 'Islamic Religious Education',
    'music': 'Music',
    'science': 'Science',
}


def _canonical_la(name):
    """Map a Pre-Primary section title onto the catalogue's learning-area name."""
    key = re.sub(r'\s+', ' ', (name or '').strip().lower())
    return _LA_CANON.get(key, (name or '').strip().title())


def main():
    catalogue = {}
    for doc in MANIFEST:
        f = TEXT_DIR / (doc['id'] + '.txt')
        if not f.exists():
            continue
        text = f.read_text(encoding='utf-8', errors='ignore')

        # The lower-primary designs bundle Grades 1-3 in one PDF; split them so
        # each grade becomes its own catalogue entry. `only` keeps the two
        # learning areas of the combined Creative/Indigenous book apart.
        parts = split_by_grade(text, only=doc['learningArea']) \
            if doc['grade'] == 'GRADE_1_3' else []
        if parts:
            parts = _merge_grade_parts(parts)

        # Pre-Primary books bundle every activity area; each becomes its own
        # entry under the same grade.
        if not parts and doc['grade'] in ('PP1', 'PP2'):
            la_parts = split_by_learning_area(text)
            if la_parts:
                for la_name, chunk in la_parts:
                    strands = parse_design(chunk)
                    if not strands:
                        continue
                    slug = re.sub(r'[^a-z0-9]+', '_', la_name.lower()).strip('_')
                    key = f"{doc['id']}_{slug}"
                    catalogue[key] = {
                        'id': key,
                        'grade': doc['grade'],
                        'learningArea': _canonical_la(la_name),
                        'label': f'{_canonical_la(la_name)} - {doc["grade"]}',
                        'driveId': doc['driveId'],
                        'strands': strands,
                    }
                continue

        if not parts:
            parts = [(doc['grade'], text)]

        for grade_label, chunk in parts:
            strands = parse_design(chunk)
            if not strands:
                continue
            key = doc['id'] if len(parts) == 1 else f"{doc['id']}_{grade_label.lower()}"
            catalogue[key] = {
                'id': key,
                'grade': grade_label,
                'learningArea': doc['learningArea'],
                'label': f"{doc['learningArea']} - {grade_label.replace('_', ' ').title()}",
                'driveId': doc['driveId'],
                'strands': strands,
            }

    out = Path('catalogue.json')
    out.write_text(json.dumps(catalogue, indent=1, ensure_ascii=False), encoding='utf-8')

    tot_s = tot_ss = tot_o = 0
    for c in catalogue.values():
        for s in c['strands']:
            tot_s += 1
            tot_ss += len(s['subStrands'])
            tot_o += sum(len(x['outcomes']) for x in s['subStrands'])
    print(f'documents parsed : {len(catalogue)}')
    print(f'strands          : {tot_s}')
    print(f'sub-strands      : {tot_ss}')
    print(f'learning outcomes: {tot_o}')
    print(f'-> {out}')


if __name__ == '__main__':
    main()
