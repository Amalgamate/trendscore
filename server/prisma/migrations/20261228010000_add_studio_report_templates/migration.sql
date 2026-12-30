-- Studio report designs (renderer v1): 12 layouts x 17 palettes.
-- Keys must match STUDIO_TEMPLATES in StudioReportTemplate.v1.jsx.
INSERT INTO "report_templates" ("id", "key", "name", "version", "isActive")
SELECT (gen_random_uuid())::text,
       'studio1-' || l.k || '-' || p.k,
       l.n || ' · ' || p.n,
       1, true
FROM (VALUES ('band','Banner'), ('spine','Spine'), ('crest','Heritage Crest'),
             ('editorial','Editorial'), ('cards','Soft Cards'), ('ledger','Ledger'),
             ('mirror','Mirror Spine'), ('masthead','Masthead'), ('frame','Gallery Frame'),
             ('arch','Arch'), ('wash','Colour Wash'), ('minimal','Minimal')) AS l(k, n)
CROSS JOIN (VALUES ('indigo','Indigo'), ('savanna','Savanna'), ('forest','Forest'),
             ('maroon','Maroon'), ('ocean','Ocean'), ('plum','Plum'),
             ('slate','Slate'), ('royal','Royal'), ('teal','Teal'),
             ('crimson','Crimson'), ('midnight','Midnight Gold'), ('olive','Olive'),
             ('terracotta','Terracotta'), ('charcoal','Charcoal'), ('berry','Berry'),
             ('emerald','Emerald'), ('school','School Colours')) AS p(k, n)
ON CONFLICT ("key") DO NOTHING;
