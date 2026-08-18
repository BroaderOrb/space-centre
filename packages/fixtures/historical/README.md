# historical fixtures

Researched ~50 real flights for Track A (PR-A00). Data file only. Does not write Postgres. Does not block Timeline.

Envelope: `{ generatedAt, count, schema, items }`. Each item is a `LaunchDraft` (`packages/contracts/schema/launch-draft.json`). Bindings stay `_generic` until PR-C03. `featured` is false on every row.

`public_id` is the COSPAR launch series when one exists (`1957-001`). Flights that never received a series use `sc-{yyyyMMdd}-{slug}` (`sc-19860128-challenger`, `sc-20160901-amos-6`).

Default rail is `class=orbital`. New Shepard NS-16 is `class=suborbital`, `featured=false` — off the rail. Amos-6 and Nedelin stay on the rail as `class=orbital`, `status=prelaunch_failure`.

## `launches.json`

50 rows, 1957–2024. Architecture named set plus 1960s / 2020s filler for density clustering.

| public_id | NET (UTC date) | name | status | class |
| --- | --- | --- | --- | --- |
| 1957-001 | 1957-10-04 | Sputnik 1 | success | orbital |
| 1958-001 | 1958-02-01 | Explorer 1 | success | orbital |
| sc-19601024-nedelin | 1960-10-24 | Nedelin catastrophe | prelaunch_failure | orbital |
| 1961-012 | 1961-04-12 | Vostok 1 | success | orbital |
| 1961-019 | 1961-08-06 | Vostok 2 | success | orbital |
| 1962-003 | 1962-02-20 | Mercury-Atlas 6 | success | orbital |
| 1963-023 | 1963-06-16 | Vostok 6 | success | orbital |
| 1964-065 | 1964-10-12 | Voskhod 1 | success | orbital |
| 1965-022 | 1965-03-18 | Voskhod 2 | success | orbital |
| 1965-043 | 1965-06-03 | Gemini 4 | success | orbital |
| 1966-006 | 1966-01-31 | Luna 9 | success | orbital |
| 1966-020 | 1966-03-16 | Gemini 8 | success | orbital |
| 1967-037 | 1967-04-23 | Soyuz 1 | failure | orbital |
| 1968-089 | 1968-10-11 | Apollo 7 | success | orbital |
| 1968-118 | 1968-12-21 | Apollo 8 | success | orbital |
| 1969-043 | 1969-05-18 | Apollo 10 | success | orbital |
| sc-19690703-n1-5l | 1969-07-03 | N-1 5L | failure | orbital |
| 1969-059 | 1969-07-16 | Apollo 11 | success | orbital |
| 1970-029 | 1970-04-11 | Apollo 13 | success | orbital |
| sc-19721123-n1-7l | 1972-11-23 | N-1 7L | failure | orbital |
| 1973-027 | 1973-05-14 | Skylab 1 | partial_failure | orbital |
| 1981-034 | 1981-04-12 | STS-1 | success | orbital |
| sc-19830926-soyuz-t-10-1 | 1983-09-26 | Soyuz T-10-1 | prelaunch_failure | orbital |
| sc-19860128-challenger | 1986-01-28 | STS-51-L Challenger | failure | orbital |
| sc-19960604-ariane-v88 | 1996-06-04 | Ariane V88 | failure | orbital |
| 2003-003 | 2003-01-16 | STS-107 Columbia | failure | orbital |
| 2008-048 | 2008-09-28 | Falcon 1 Flight 4 | success | orbital |
| 2010-026 | 2010-06-04 | Falcon 9 Flight 1 | success | orbital |
| sc-20150628-crs-7 | 2015-06-28 | CRS-7 | failure | orbital |
| 2016-038 | 2016-06-15 | Falcon 9 first RTLS | success | orbital |
| sc-20160901-amos-6 | 2016-09-01 | Amos-6 | prelaunch_failure | orbital |
| sc-20170525-electron-1 | 2017-05-25 | Electron first | failure | orbital |
| sc-20170702-cz5-y2 | 2017-07-02 | Long March 5 Y2 | failure | orbital |
| 2018-017 | 2018-02-06 | Falcon Heavy demo | success | orbital |
| 2019-074 | 2019-11-11 | Starlink-1 | success | orbital |
| 2019-097 | 2019-12-27 | Long March 5 Y3 | success | orbital |
| 2020-033 | 2020-05-30 | Crew Dragon Demo-2 | success | orbital |
| 2020-049 | 2020-07-23 | Tianwen-1 | success | orbital |
| 2020-052 | 2020-07-30 | Mars 2020 | success | orbital |
| 2020-084 | 2020-11-16 | Crew-1 | success | orbital |
| 2020-087 | 2020-11-23 | Chang'e 5 | success | orbital |
| sc-20210720-ns-16 | 2021-07-20 | New Shepard NS-16 | success | suborbital |
| 2021-084 | 2021-09-16 | Inspiration4 | success | orbital |
| 2021-130 | 2021-12-25 | James Webb Space Telescope | success | orbital |
| 2022-156 | 2022-11-16 | SLS Artemis I | success | orbital |
| 2023-053 | 2023-04-14 | JUICE | success | orbital |
| sc-20230420-starship-ift-1 | 2023-04-20 | Starship IFT-1 | failure | orbital |
| 2023-098 | 2023-07-14 | Chandrayaan-3 | success | orbital |
| 2024-006 | 2024-01-08 | Vulcan Cert-1 | success | orbital |
| sc-20241013-starship-ift-5 | 2024-10-13 | Starship IFT-5 | success | orbital |

## Sources

Attached only where a real official or catalog URL is known. Do not invent URLs. Soyuz T-10-1 still has no verified official report URL.

Weighting (failures bias toward official reports):

| weight | kind | use |
| --- | --- | --- |
| 100 | `official_report` | Primary accident / mishap report (Rogers, CAIB, NASA IRT, FAA IFT closeout, CIA Nedelin Special Report) |
| 90 | `official_report` | Secondary official volume or NASA History Series literature (CAIB synopsis, crew survival, Siddiqi SP-4408) |
| 80 | `operator_manifest` | Operator investigation closeout when no public government report URL exists (Amos-6 / SpaceX Updates) |
| 70 | `operator_manifest` | Operator or customer mission page |
| 50 | `structured_catalog` | NSSDCA Master Catalog |
| 40 | `encyclopedia` | NASA History articles that are not accident boards |

Named-failure index (PR-A04). Human-drafted window summaries (`created_by=human`, `is_current=true`) sit on Nedelin, N-1 5L/7L, Challenger, Columbia, CRS-7, Amos-6, and Starship IFT-1/IFT-5 only. Ariane V88 and the other catalog rows in this table have sources but no summary.

| Launch | URL | title | kind | weight |
| --- | --- | --- | --- | --- |
| Nedelin | https://www.archives.gov/files/declassification/iscap/pdf/2012-023-doc-4.pdf | CIA Special Report: Soviet Missile Disaster in 1960 | official_report | 100 |
| Nedelin | https://ntrs.nasa.gov/citations/20000088626 | Challenge to Apollo (NASA SP-2000-4408) | official_report | 90 |
| N-1 5L | https://ntrs.nasa.gov/citations/20000088626 | Challenge to Apollo (NASA SP-2000-4408) | official_report | 90 |
| N-1 5L | https://www.nasa.gov/history/50-years-ago-national-goal-nears-fulfillment/ | NASA History: N-1 5L, 3 July 1969 | encyclopedia | 40 |
| N-1 7L | https://ntrs.nasa.gov/citations/20000088626 | Challenge to Apollo (NASA SP-2000-4408) | official_report | 90 |
| STS-51-L Challenger | https://www.nasa.gov/history/rogersrep/genindex.htm | Report of the Presidential Commission on the Space Shuttle Challenger Accident (Rogers Commission) | official_report | 100 |
| STS-51-L Challenger | https://ntrs.nasa.gov/citations/19860015255 | NTRS Volume 1 of the Rogers Commission report | official_report | 100 |
| Ariane V88 | https://esamultimedia.esa.int/docs/esa-x-1819eng.pdf | ARIANE 5 Flight 501 Failure — Report by the Inquiry Board | official_report | 100 |
| Ariane V88 | https://www.esa.int/Newsroom/Press_Releases/Ariane_501_-_Presentation_of_Inquiry_Board_report | ESA press presentation of the Inquiry Board report | official_report | 90 |
| STS-107 Columbia | https://ntrs.nasa.gov/citations/20030066167 | Columbia Accident Investigation Board Report | official_report | 100 |
| STS-107 Columbia | https://www.nasa.gov/history/columbia-accident-investigation-board-synopsis/ | NASA History: CAIB Synopsis | official_report | 90 |
| STS-107 Columbia | https://www.nasa.gov/wp-content/uploads/2015/01/298870main_SP-2008-565.pdf | Columbia Crew Survival Investigation Report (NASA SP-2008-565) | official_report | 90 |
| STS-107 Columbia | https://www.nasa.gov/remembering-columbia-sts-107/ | NASA: Remembering the Columbia STS-107 Mission | operator_manifest | 70 |
| CRS-7 | https://www.nasa.gov/sites/default/files/atoms/files/public_summary_nasa_irt_spacex_crs-7_final.pdf | NASA IRT SpaceX CRS-7 Accident Investigation Report Public Summary | official_report | 100 |
| CRS-7 | https://www.spacex.com/launches/crs7 | SpaceX: CRS-7 Mission | operator_manifest | 70 |
| CRS-7 | https://www.nasa.gov/blogs/spacestation/2015/06/28/spacex-crs-7-status/ | NASA: SpaceX CRS-7 Status | operator_manifest | 70 |
| Amos-6 | https://www.spacex.com/updates | SpaceX Updates: AMOS-6 static-fire anomaly | operator_manifest | 80 |
| Starship IFT-1 | https://www.faa.gov/newsroom/faa-closes-spacex-starship-mishap-investigation | FAA Closes SpaceX Starship Mishap Investigation | official_report | 100 |
| Starship IFT-1 | https://www.spacex.com/launches/starship-flight-test | SpaceX: Starship Flight Test (IFT-1) | operator_manifest | 70 |
| Electron first | https://rocketlabcorp.com/missions/launches/its-a-test/ | Rocket Lab: It's a Test | operator_manifest | 70 |
| Starship IFT-5 | https://www.spacex.com/launches/starship-flight-5 | SpaceX: Starship's Fifth Flight Test | operator_manifest | 70 |
| Explorer 1 | https://www.nasa.gov/mission/explorer-1/ | NASA: Explorer 1 | operator_manifest | 70 |
| Apollo 11 | https://www.nasa.gov/mission/apollo-11/ | NASA: Apollo 11 | operator_manifest | 70 |
| Sputnik 1 | https://www.nasa.gov/history/sputnik/index.html | NASA History: Sputnik and the Dawn of the Space Age | encyclopedia | 40 |

No public FAA Amos-6 closeout page was found; the SpaceX Updates statement is the operator investigation record. No Soviet accident-board URL was found for Nedelin or N-1.

COSPAR-assigned rows also cite NSSDCA Master Catalog object pages (`structured_catalog`), e.g. https://nssdc.gsfc.nasa.gov/nmc/spacecraft/display.action?id=1957-001B.

Seed (`just seed`) is an API/Drizzle command in a later PR. This directory is input only.
