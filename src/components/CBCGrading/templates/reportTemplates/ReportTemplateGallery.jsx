import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Check } from 'lucide-react';
import { resolveReportTemplateComponent } from './registry';
import { STUDIO_PALETTES } from './StudioReportTemplate.v1';

const PAGE_W = 794;

/** Scales an A4 report to whatever width it is given, so nothing scrolls sideways. */
const Fit = ({ templateKey, data, id, thumbnail }) => {
    const box = useRef(null);
    const [scale, setScale] = useState(0);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / PAGE_W)));
        observer.observe(box.current);
        return () => observer.disconnect();
    }, []);
    const Report = resolveReportTemplateComponent(templateKey);
    return (
        <div ref={box} className={`w-full ${thumbnail ? 'overflow-hidden pointer-events-none bg-white' : ''}`} style={thumbnail ? { aspectRatio: '794 / 1123' } : undefined}>
            {scale > 0 && (
                <div style={{ width: PAGE_W, zoom: scale, margin: '0 auto' }}>
                    <Report reportData={data} id={id} />
                </div>
            )}
        </div>
    );
};

/** One entry per layout; Studio colour variants are grouped under it. */
const group = (templates) => {
    const groups = new Map();
    templates.forEach((t) => {
        const [, layout, palette] = t.key.match(/^studio1-(\w+)-(\w+)$/) || [];
        const key = layout || t.key;
        if (!groups.has(key)) groups.set(key, { key, name: layout ? t.name.split(' · ')[0] : t.name, variants: {} });
        groups.get(key).variants[palette || 'default'] = t;
    });
    return [...groups.values()];
};

const Swatches = ({ value, onChange, schoolColor }) => (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Colour">
        {Object.entries(STUDIO_PALETTES).map(([name, colours]) => (
            <button
                key={name}
                type="button"
                title={name === 'school' ? 'School colours' : name}
                aria-label={name === 'school' ? 'School colours' : name}
                aria-pressed={value === name}
                onClick={() => onChange(name)}
                className={`h-7 w-7 rounded-full border border-black/10 ${value === name ? 'ring-2 ring-offset-2 ring-blue-600' : ''}`}
                style={{ background: colours ? `linear-gradient(135deg, ${colours[0]} 65%, ${colours[1]} 65%)` : schoolColor }}
            />
        ))}
    </div>
);

const ReportTemplateGallery = ({ templates, selectedId, onSelect, data }) => {
    const [palette, setPalette] = useState(() => templates.find((t) => t.id === selectedId)?.key.split('-')[2] || 'indigo');
    const [openKey, setOpenKey] = useState(null);
    const groups = group(templates);
    const pick = (g) => g.variants[palette] || g.variants.default || Object.values(g.variants)[0];
    const index = groups.findIndex((g) => g.key === openKey);
    const open = groups[index];
    const step = (by) => setOpenKey(groups[(index + by + groups.length) % groups.length].key);

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') setOpenKey(null);
            if (e.key === 'ArrowLeft') step(-1);
            if (e.key === 'ArrowRight') step(1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    const renderUseButton = (template, wide) => {
        const active = template.id === selectedId;
        return (
            <button
                type="button"
                onClick={() => onSelect(template.id)}
                disabled={active}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-semibold ${wide ? 'w-full' : ''} ${active ? 'bg-blue-100 text-blue-700' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
            >
                {active && <Check size={15} />}
                {active ? 'Selected' : 'Use this design'}
            </button>
        );
    };

    return (
        <div className="space-y-5">
            <Swatches value={palette} onChange={setPalette} schoolColor={data.brandColor} />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {groups.map((g) => {
                    const template = pick(g);
                    return (
                        <div key={g.key} className={`rounded-lg border-2 p-3 space-y-3 ${template.id === selectedId ? 'border-blue-600' : 'border-gray-200'}`}>
                            <button type="button" onClick={() => setOpenKey(g.key)} aria-label={`Preview ${g.name}`} className="block w-full rounded border border-gray-100 shadow-sm hover:shadow-md">
                                <Fit templateKey={template.key} data={data} id={`thumb-${g.key}`} thumbnail />
                            </button>
                            <p className="font-semibold text-gray-800">{g.name}</p>
                            {renderUseButton(template, true)}
                        </div>
                    );
                })}
            </div>

            {open && createPortal(
                <div className="fixed inset-0 z-[1000] flex flex-col bg-gray-100" role="dialog" aria-modal="true" aria-label={`Preview ${open.name}`}>
                    <div className="flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-3">
                        <button type="button" onClick={() => step(-1)} aria-label="Previous design" className="rounded-md border p-2"><ChevronLeft size={18} /></button>
                        <div className="min-w-0">
                            <p className="truncate font-semibold text-gray-800">{open.name}</p>
                            <p className="text-xs text-gray-500">{index + 1} of {groups.length} · sample data</p>
                        </div>
                        <button type="button" onClick={() => step(1)} aria-label="Next design" className="rounded-md border p-2"><ChevronRight size={18} /></button>
                        <div className="ml-auto flex items-center gap-3">
                            {renderUseButton(pick(open))}
                            <button type="button" onClick={() => setOpenKey(null)} aria-label="Close preview" className="p-2 text-gray-500"><X size={22} /></button>
                        </div>
                    </div>
                    {Object.keys(open.variants).length > 1 && (
                        <div className="flex justify-center border-b border-gray-200 bg-white px-4 py-3">
                            <Swatches value={palette} onChange={setPalette} schoolColor={data.brandColor} />
                        </div>
                    )}
                    <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-8">
                        <div className="mx-auto max-w-[794px]">
                            <Fit key={pick(open).key} templateKey={pick(open).key} data={data} id="report-template-preview" />
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default ReportTemplateGallery;
