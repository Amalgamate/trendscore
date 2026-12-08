/**
 * Seed the KICD national curriculum catalogue.
 *
 * Source: server/prisma/data/kicd-curriculum.json, transcribed from the
 * official KICD curriculum designs (revised 2024) published at kicd.ac.ke.
 * Each entry carries the Drive document id and page numbers so every strand,
 * sub-strand and outcome can be traced back to the printed design.
 *
 * Idempotent: re-running upserts by natural key and never duplicates rows.
 *
 *   npm run seed:kicd
 */
import { PrismaClient, Grade } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

type RawOutcome = string;
interface RawSubStrand {
  number: string;
  title: string;
  lessons: number | null;
  page: number | null;
  outcomes: RawOutcome[];
}
interface RawStrand {
  number: number;
  title: string;
  themeNumber?: number | null;
  theme?: string | null;
  page: number | null;
  subStrands: RawSubStrand[];
}
interface RawDoc {
  id: string;
  grade: string;
  learningArea: string;
  label: string;
  driveId: string;
  strands: RawStrand[];
}

const DATA_FILE = path.join(__dirname, 'data', 'kicd-curriculum.json');

/** "Grade 4" / "Grades 1-3" / "PP1" -> the Prisma Grade enum value. */
function toGradeEnum(grade: string): Grade | null {
  const g = grade.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (g in Grade) return (Grade as Record<string, Grade>)[g];
  // "GRADES_1_3" style groups are expanded by the manifest, so this is only
  // reached for genuinely unknown labels.
  return null;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleCase(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(And|Of|In|To|For|The)\b/g, (w) => w.toLowerCase());
}

async function main() {
  if (!fs.existsSync(DATA_FILE)) {
    throw new Error(`Curriculum data not found: ${DATA_FILE}`);
  }
  const catalogue = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8')) as Record<string, RawDoc>;

  let areas = 0;
  let strands = 0;
  let subs = 0;
  let outcomes = 0;
  const skipped: string[] = [];

  // Group the documents by grade so sortOrder follows the official order.
  const byGrade = new Map<Grade, RawDoc[]>();
  for (const doc of Object.values(catalogue)) {
    const grade = toGradeEnum(doc.grade);
    if (!grade) {
      skipped.push(`${doc.id} (unmapped grade "${doc.grade}")`);
      continue;
    }
    if (!byGrade.has(grade)) byGrade.set(grade, []);
    byGrade.get(grade)!.push(doc);
  }

  for (const [grade, docs] of byGrade) {
    docs.sort((a, b) => a.learningArea.localeCompare(b.learningArea));

    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const slug = slugify(doc.learningArea);
      const name = titleCase(doc.learningArea);

      const area = await prisma.curriculumLearningArea.upsert({
        where: { grade_slug: { grade, slug } },
        create: {
          grade,
          name,
          slug,
          sortOrder: i,
          sourceKind: 'CURRICULUM_DESIGN',
          sourceDocId: doc.id,
          sourceDriveId: doc.driveId,
          sourceLabel: doc.label,
        },
        update: {
          name,
          sortOrder: i,
          sourceDocId: doc.id,
          sourceDriveId: doc.driveId,
          sourceLabel: doc.label,
        },
      });
      areas++;

      for (let si = 0; si < doc.strands.length; si++) {
        const rs = doc.strands[si];
        const strandNumber = String(rs.number);
        // 0 for the numbered designs; the theme number for the language
        // designs, which repeat strands 1..4 under every theme.
        const themeNumber = rs.themeNumber ?? 0;

        // Strands are unique per (area, number, theme).
        const strand = await prisma.curriculumStrand.upsert({
          where: {
            learningAreaId_number_themeNumber: {
              learningAreaId: area.id,
              number: strandNumber,
              themeNumber,
            },
          },
          create: {
            learningAreaId: area.id,
            number: strandNumber,
            name: titleCase(rs.title),
            themeNumber,
            themeName: rs.theme ? titleCase(rs.theme) : null,
            sortOrder: si,
            sourcePage: rs.page,
          },
          update: {
            name: titleCase(rs.title),
            themeName: rs.theme ? titleCase(rs.theme) : null,
            sortOrder: si,
            sourcePage: rs.page,
          },
        });
        strands++;

        for (let ssi = 0; ssi < rs.subStrands.length; ssi++) {
          const rss = rs.subStrands[ssi];
          const sub = await prisma.curriculumSubStrand.upsert({
            where: { strandId_number: { strandId: strand.id, number: rss.number } },
            create: {
              strandId: strand.id,
              number: rss.number,
              name: titleCase(rss.title),
              lessons: rss.lessons ?? null,
              sortOrder: ssi,
              sourcePage: rss.page ?? null,
            },
            update: {
              name: titleCase(rss.title),
              lessons: rss.lessons ?? null,
              sortOrder: ssi,
              sourcePage: rss.page ?? null,
            },
          });
          subs++;

          // Outcomes are lettered a, b, c ... in document order.
          for (let oi = 0; oi < rss.outcomes.length; oi++) {
            const letter = String.fromCharCode(97 + (oi % 26));
            const text = rss.outcomes[oi].trim();
            if (!text) continue;
            await prisma.curriculumOutcome.upsert({
              where: { subStrandId_letter: { subStrandId: sub.id, letter } },
              create: { subStrandId: sub.id, letter, text, sortOrder: oi },
              update: { text, sortOrder: oi },
            });
            outcomes++;
          }
        }
      }
    }
  }

  console.log('KICD curriculum catalogue seeded');
  console.log(`  learning areas : ${areas}`);
  console.log(`  strands        : ${strands}`);
  console.log(`  sub-strands    : ${subs}`);
  console.log(`  outcomes       : ${outcomes}`);
  if (skipped.length) {
    console.log(`  skipped        : ${skipped.length}`);
    for (const s of skipped) console.log(`    - ${s}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
