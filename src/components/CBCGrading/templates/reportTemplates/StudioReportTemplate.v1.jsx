import React from 'react';
import { CBE_GRADE_LEGEND, ASSESSMENT_STATUS_CODES } from '../../../../utils/cbeGrading';
import PathwayPredictionPage from '../PathwayPredictionPage';

/**
 * Studio report designs, renderer v1.
 *
 * One renderer, many designs: a design is a layout + a palette.
 * DO NOT change how v1 looks once a school has issued reports with it, because
 * saved reports re-render through this file. Copy it to v2 and register new
 * `studio2-*` keys instead.
 */
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = '"Segoe UI", Arial, sans-serif';
const ROUND = '"Trebuchet MS", "Segoe UI", sans-serif';

export const STUDIO_LAYOUTS = ['band', 'spine', 'crest', 'editorial', 'cards', 'ledger', 'mirror', 'masthead', 'frame', 'arch', 'wash', 'minimal'];

export const STUDIO_PALETTES = {
    indigo: ['#283593', '#f5a623', '#eceefa'],
    savanna: ['#8a4b12', '#d9a441', '#faf1e4'],
    forest: ['#1e5b43', '#b9963b', '#e8f3ee'],
    maroon: ['#7b1f34', '#c99a5b', '#f8ebee'],
    ocean: ['#075e7a', '#2bb3a3', '#e4f4f7'],
    plum: ['#5b2a6e', '#e58a6b', '#f4ecf7'],
    slate: ['#2f3b4c', '#e0533d', '#edf0f4'],
    royal: ['#1446a0', '#d62246', '#e8eefa'],
    teal: ['#0f6e6e', '#e2a33b', '#e6f4f3'],
    crimson: ['#9b1c2e', '#2f3b4c', '#fbeaec'],
    midnight: ['#111c3f', '#c9a227', '#eceef5'],
    olive: ['#55611f', '#c2702e', '#f2f3e6'],
    terracotta: ['#a4472b', '#2f7f76', '#faece7'],
    charcoal: ['#262626', '#d4a017', '#efefef'],
    berry: ['#8a1c62', '#3c8dbc', '#f9e9f3'],
    emerald: ['#06684a', '#e07a5f', '#e5f5ee'],
    school: null, // uses the school's own brand colour
};

const PAGE = { width: 794, minHeight: 1123, boxSizing: 'border-box', background: '#fff', color: '#1c2333', display: 'flex', flexDirection: 'column', position: 'relative', margin: '0 auto 16px' };
const cell = { padding: '7px 8px', borderBottom: '1px solid #e3e6ec', textAlign: 'center' };
const words = (s) => (s || '').replace(/_/g, ' ');

const COMPETENCIES = ['communication', 'collaboration', 'criticalThinking', 'creativity', 'citizenship', 'learningToLearn', 'selfEfficacy', 'digitalLiteracy'];
const VALUES = ['love', 'responsibility', 'respect', 'unity', 'peace', 'patriotism', 'integrity'];
const label = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

// The print window leaves page margins, so a full 794px page must be scaled to fit A4.
const PRINT_CSS = '.print-page .studio-page { zoom: 0.9; margin: 0 auto !important; }';

// Darkens a pale school colour so white text on it stays readable.
const readable = (hex) => {
    const match = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!match) return hex;
    const rgb = [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16));
    const light = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    const k = light > 110 ? 110 / light : 1;
    return `rgb(${rgb.map((v) => Math.round(v * k)).join(',')})`;
};

const StudioReportTemplate = ({ reportData, id = 'termly-report-content', layout = 'band', palette = 'indigo' }) => {
    if (!reportData) return null;

    const brand = readable(reportData.schoolColor || reportData.brandColor || '#283593');
    const [main, accent, tint] = STUDIO_PALETTES[palette] || [brand, '#c99a5b', '#f2f4f8'];
    const font = ['crest', 'ledger', 'masthead', 'frame'].includes(layout) ? SERIF : ['cards', 'arch'].includes(layout) ? ROUND : SANS;
    const learner = reportData.learner || {};
    const name = `${learner.firstName || ''} ${learner.lastName || ''}`.trim();
    const subjects = reportData.summative?.summary?.bySubject || [];
    const averages = reportData.summative?.summary?.byCategoryAverages || [];
    const comments = reportData.comments || {};
    const attendance = reportData.attendance;
    const overall = reportData.overallPerformance?.overallGrade || reportData.overallPerformance?.grade;

    const dark = layout === 'band' || layout === 'arch';
    const centred = ['crest', 'masthead', 'arch'].includes(layout);
    const stacked = { flexDirection: 'column', textAlign: 'center' };
    const zebra = ['band', 'mirror', 'arch', 'wash'].includes(layout);
    const header = {
        band: { background: main, color: '#fff', borderBottom: `9px solid ${accent}`, padding: '28px 40px' },
        spine: { padding: '34px 40px 10px 0' },
        crest: { padding: '28px 0 16px', margin: '0 40px', borderBottom: `2px solid ${accent}`, flexDirection: 'column', textAlign: 'center' },
        editorial: { borderTop: `18px solid ${accent}`, padding: '26px 40px 10px' },
        cards: { background: '#fff', margin: '18px 18px 0', borderRadius: 18, borderLeft: `12px solid ${main}`, padding: '20px 24px' },
        ledger: { flexDirection: 'row-reverse', justifyContent: 'space-between', margin: '0 40px', padding: '34px 0 14px', borderBottom: '3px double #1c2333' },
        mirror: { flexDirection: 'row-reverse', textAlign: 'right', padding: '34px 0 10px 40px' },
        masthead: { ...stacked, margin: '24px 40px 0', padding: '16px 0', borderTop: `5px solid ${main}`, borderBottom: `4px double ${main}` },
        frame: { margin: '14px 14px 0', padding: '22px 26px', border: `1px solid ${accent}` },
        arch: { ...stacked, background: main, color: '#fff', padding: '20px 40px 30px', borderRadius: '0 0 50% 50% / 0 0 44px 44px' },
        wash: { background: tint, padding: '34px 40px 24px' },
        minimal: { margin: '0 40px', padding: '48px 0 12px', borderBottom: `1px solid ${main}` },
    }[layout];
    const frame = {
        spine: { paddingLeft: 92 },
        crest: { border: `10px double ${main}` },
        cards: { background: tint },
        mirror: { paddingRight: 92 },
        frame: { border: `4px solid ${main}` },
        wash: { borderBottom: `16px solid ${main}` },
    }[layout] || {};
    const left = layout === 'spine' ? '0' : '40px';
    const right = layout === 'mirror' ? '0' : '40px';
    const bodyStyle = layout === 'cards'
        ? { background: '#fff', margin: '14px 18px 18px', borderRadius: 18, padding: '20px 24px', flex: 1, display: 'flex', flexDirection: 'column' }
        : { padding: `16px ${right} 28px ${left}`, flex: 1, display: 'flex', flexDirection: 'column' };

    const heading = (text) => <h3 style={{ color: main, fontSize: 13, fontWeight: 700, textTransform: 'uppercase', margin: '14px 0 8px' }}>{text}</h3>;
    const edge = layout === 'spine' ? 'Right' : 'Left';
    const spine = (layout === 'spine' || layout === 'mirror') && (
        <div style={{ position: 'absolute', top: 0, bottom: 0, [layout === 'spine' ? 'left' : 'right']: 0, width: 60, background: main, [`border${edge}`]: `8px solid ${accent}` }} />
    );

    // How the results are drawn. This is what makes layouts differ in substance.
    const structure = {
        band: 'table', ledger: 'table', spine: 'bars', wash: 'bars', cards: 'tiles', arch: 'tiles',
        crest: 'matrix', frame: 'matrix', editorial: 'summary', masthead: 'summary', mirror: 'dial', minimal: 'dial',
    }[layout];
    const grade = (s) => s.cbcGrade || s.grade || '-';
    const pct = (s) => Number(s.averagePercentage) || 0;
    const ranked = [...subjects].sort((a, b) => pct(b) - pct(a));
    const take = Math.min(3, Math.floor(ranked.length / 2));
    const line = (s, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid #e3e6ec', fontSize: 12 }}>
            <span>{s.subject}</span><b style={{ color: main }}>{pct(s)}% · {grade(s)}</b>
        </div>
    );
    const results = {
        bars: () => subjects.map((s, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 7, fontSize: 12 }}>
                <span style={{ width: 190 }}>{s.subject}</span>
                <div style={{ flex: 1, height: 16, background: tint, borderRadius: 8 }}>
                    <div style={{ width: `${Math.min(100, pct(s))}%`, height: 16, background: main, borderRadius: 8 }} />
                </div>
                <b style={{ width: 82, textAlign: 'right' }}>{pct(s)}% {grade(s)}</b>
            </div>
        )),
        tiles: () => (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                {subjects.map((s, i) => (
                    <div key={i} style={{ background: tint, borderTop: `5px solid ${i % 2 ? accent : main}`, borderRadius: 10, padding: 10, textAlign: 'center' }}>
                        <div style={{ fontSize: 28, fontWeight: 700, color: main }}>{grade(s)}</div>
                        <div style={{ fontSize: 11 }}>{s.subject}</div>
                        <div style={{ fontSize: 10, color: '#667' }}>{pct(s)}%</div>
                    </div>
                ))}
            </div>
        ),
        matrix: () => (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                    <tr>{['Learning area', 'BE', 'AE', 'ME', 'EE', 'Score'].map((h) => <th key={h} style={{ ...cell, border: `1px solid ${main}`, background: main, color: '#fff' }}>{h}</th>)}</tr>
                </thead>
                <tbody>
                    {subjects.map((s, i) => (
                        <tr key={i}>
                            <td style={{ ...cell, border: '1px solid #ccd', textAlign: 'left' }}>{s.subject}</td>
                            {['BE', 'AE', 'ME', 'EE'].map((band) => {
                                const hit = String(grade(s)).startsWith(band);
                                return <td key={band} style={{ ...cell, border: '1px solid #ccd', width: 56, background: hit ? tint : '#fff', color: main, fontWeight: 700 }}>{hit ? grade(s) : ''}</td>;
                            })}
                            <td style={{ ...cell, border: '1px solid #ccd' }}>{pct(s)}% · {grade(s)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        ),
        summary: () => (
            <div>
                <div style={{ display: 'flex', gap: 14, marginBottom: 14 }}>
                    {[['Strongest areas', ranked.slice(0, take), main], ['Practise next', ranked.slice(ranked.length - take), accent]].map(([title, list, colour]) => (
                        <div key={title} style={{ flex: 1, borderLeft: `6px solid ${colour}`, background: tint, padding: '10px 14px' }}>
                            <b style={{ fontSize: 13 }}>{title}</b>
                            {list.map((s, i) => <div key={i} style={{ fontSize: 16, marginTop: 6 }}>{s.subject}</div>)}
                        </div>
                    ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 24 }}>{subjects.map(line)}</div>
            </div>
        ),
        dial: () => {
            const mean = subjects.length ? Math.round(subjects.reduce((sum, s) => sum + pct(s), 0) / subjects.length) : 0;
            return (
                <div style={{ display: 'flex', gap: 26 }}>
                    <div style={{ width: 190, textAlign: 'center' }}>
                        <div style={{ width: 150, height: 150, boxSizing: 'border-box', margin: '0 auto', borderRadius: 75, border: `14px solid ${main}`, paddingTop: 36, fontSize: 36, fontWeight: 700 }}>{mean}%</div>
                        <p style={{ fontSize: 12 }}>Average across {subjects.length} learning areas</p>
                    </div>
                    <div style={{ flex: 1 }}>{subjects.map(line)}</div>
                </div>
            );
        },
    }[structure];

    return (
        <div id={id} style={{ fontFamily: font }}>
            <style>{PRINT_CSS}</style>
            <div className="pdf-report-page studio-page" style={{ ...PAGE, ...frame, fontFamily: font }}>
                {spine}
                <header style={{ display: 'flex', alignItems: 'center', gap: 18, ...header }}>
                    <img src={reportData.logoUrl || '/branding/logo.png'} alt="Logo" style={{ width: 76, height: 76, objectFit: 'contain', background: '#fff', borderRadius: 38 }} />
                    <div style={{ flex: layout === 'ledger' ? 1 : undefined }}>
                        <h1 style={{ fontSize: layout === 'editorial' ? 32 : 24, fontWeight: 700, color: dark ? '#fff' : main, margin: 0 }}>{reportData.schoolName || 'School name'}</h1>
                        <p style={{ fontSize: 11, margin: '4px 0 0' }}>{[reportData.schoolAddress, reportData.schoolPhone, reportData.schoolEmail].filter(Boolean).join(' · ')}</p>
                        <p style={{ fontSize: 13, fontWeight: 700, margin: '8px 0 0', textTransform: 'uppercase', justifyContent: centred ? 'center' : 'flex-start' }}>Termly Progress Report · {words(reportData.term)} {reportData.academicYear}</p>
                    </div>
                </header>

                <div style={bodyStyle}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12, background: tint, padding: 12, borderRadius: 8 }}>
                        <span>Learner: <b>{name}</b></span>
                        <span>Grade: <b>{words(learner.grade)} {learner.stream || ''}</b></span>
                        <span>Adm. No: <b>{learner.admissionNumber}</b></span>
                        <span>Overall: <b style={{ color: main }}>{overall || 'In progress'}</b></span>
                        {attendance && <span>Attendance: <b>{attendance.present ?? 0} of {attendance.totalDays ?? 0} days</b></span>}
                    </div>

                    {heading('Learning areas')}
                    {subjects.length === 0 && <p style={{ fontSize: 12 }}>No assessment results recorded for this term.</p>}
                    {results ? results() : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                            <tr style={{ color: main }}>
                                {['Learning area', 'Score', 'Level', 'Grade'].map((h, i) => <th key={h} style={{ ...cell, textAlign: i ? 'center' : 'left', borderBottom: `2px solid ${main}` }}>{h}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {subjects.map((s, i) => (
                                <tr key={i} style={zebra && i % 2 === 0 ? { background: tint } : undefined}>
                                    <td style={{ ...cell, textAlign: 'left' }}>{s.subject}</td>
                                    <td style={cell}>{s.averagePercentage}%</td>
                                    <td style={cell}>{s.achievementLevel ?? '-'}</td>
                                    <td style={{ ...cell, color: main, fontWeight: 700 }}>{s.cbcGrade || s.grade}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    )}

                    {averages.length > 0 && (
                        <p style={{ fontSize: 11, margin: '10px 0 0' }}>{averages.map((a) => `${a.category}: ${a.averagePercentage}% (${a.grade})`).join('  ·  ')}</p>
                    )}

                    {heading("Class teacher's remarks")}
                    <p style={{ fontSize: 12, fontStyle: 'italic', margin: 0 }}>{comments.classTeacher || 'No remarks recorded.'}</p>
                    {comments.headTeacher && (
                        <>
                            {heading("Head teacher's remarks")}
                            <p style={{ fontSize: 12, fontStyle: 'italic', margin: 0 }}>{comments.headTeacher}</p>
                        </>
                    )}

                    <p style={{ fontSize: 9, color: '#667', margin: '14px 0 0' }}>
                        {CBE_GRADE_LEGEND.map((g) => `${g.gradeCode} = Level ${g.achievementLevel}`).join(', ')}. {ASSESSMENT_STATUS_CODES.map((c) => `${c.code} = ${c.label}`).join(', ')}.
                    </p>

                    <div style={{ marginTop: 'auto', display: 'flex', gap: 30, alignItems: 'flex-end', paddingTop: 30, fontSize: 10, textAlign: 'center' }}>
                        {[['Class Teacher', comments.classTeacherName], ['Head Teacher', comments.headTeacherName]].map(([role, who]) => (
                            <div key={role} style={{ flex: 1, borderTop: '1px solid #99a', paddingTop: 5 }}>{role}{who ? `: ${who}` : ''}</div>
                        ))}
                        {reportData.schoolStamp && <img src={reportData.schoolStamp} alt="Stamp" style={{ width: 64, height: 64, objectFit: 'contain' }} />}
                    </div>
                    <p style={{ fontSize: 9, color: '#778', textAlign: 'center', margin: '10px 0 0' }}>
                        {comments.nextTermOpens && !reportData.hideReportDates ? `Next term opens: ${comments.nextTermOpens}. ` : ''}Valid only with official school stamp and signatures.
                    </p>
                </div>
            </div>

            <div className="pdf-report-page studio-page" style={{ ...PAGE, fontFamily: font, padding: 48, borderTop: `14px solid ${main}` }}>
                {[['Core competencies', COMPETENCIES, reportData.coreCompetencies], ['Values', VALUES, reportData.values]].map(([title, keys, source]) => (
                    <div key={title}>
                        {heading(title)}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
                            {keys.map((k) => (
                                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', background: tint, padding: '8px 12px', borderRadius: 8 }}>
                                    <span>{label(k)}</span><b style={{ color: main }}>{source?.[k] ?? 'N/A'}</b>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
                {heading('Co-curricular activities')}
                {(reportData.coCurricular || []).length === 0 && <p style={{ fontSize: 12 }}>None recorded this term.</p>}
                {(reportData.coCurricular || []).map((a, i) => (
                    <p key={i} style={{ fontSize: 12, margin: '0 0 6px' }}><b>{a.activityName}:</b> {a.achievements || a.remarks || 'Participation recorded'}</p>
                ))}
                <p style={{ marginTop: 'auto', fontSize: 10, color: '#778' }}>{name}</p>
            </div>

            {reportData.pathwayPrediction && <PathwayPredictionPage data={reportData} brandColor={main} />}
        </div>
    );
};

/** { 'studio1-band-indigo': Component, ... } */
export const STUDIO_TEMPLATES = Object.fromEntries(
    STUDIO_LAYOUTS.flatMap((layout) => Object.keys(STUDIO_PALETTES).map((palette) => [
        `studio1-${layout}-${palette}`,
        (props) => <StudioReportTemplate {...props} layout={layout} palette={palette} />,
    ]))
);
