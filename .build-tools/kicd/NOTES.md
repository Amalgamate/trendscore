# KICD harvest notes

## Known gap: Grade 9 Arabic (`GRADE_9_arabic`)

Drive id `14N6beLZiLrDRAxvHQE-w7e7rf-2xaCkq` — the exact id KICD's own
"Junior School Designs" page embeds (page id 7835, Grade 9 → Arabic).

Google returns **"You can't access this item because it is in violation of our
Terms of Service"** on every access route:

| route | status |
| --- | --- |
| `/file/d/<id>/view` | 403 |
| `/file/d/<id>/preview` (harvester) | blocked page text |
| `/uc?export=download&id=` | 404 |
| `/thumbnail?id=&sz=w2000` | 200 but "Terms of Service" HTML |
| `lh3.googleusercontent.com/d/<id>` | 200 but same blocked HTML |

This is an upstream takedown, not a parser or harvester bug. Grade 9 therefore
ships with 14 of the 15 learning areas KICD lists; re-check the id
periodically and re-run `harvest.js` + `parse-catalogue.py` if it comes back.

All other 131 documents harvest and parse cleanly.
