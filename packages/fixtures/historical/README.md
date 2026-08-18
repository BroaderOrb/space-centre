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

Attached only where a real official or catalog URL is known. Omitted when unsure (Nedelin, N-1, Soyuz T-10-1, CRS-7 IRT PDF, Amos-6). PR-A04 can add the rest.

| Launch | URL | title | kind |
| --- | --- | --- | --- |
| STS-51-L Challenger | https://www.nasa.gov/history/rogersrep/genindex.htm | Report of the Presidential Commission on the Space Shuttle Challenger Accident (Rogers Commission) | official_report |
| STS-51-L Challenger | https://ntrs.nasa.gov/citations/19860015255 | NTRS Volume 1 of the Rogers Commission report | official_report |
| STS-107 Columbia | https://ntrs.nasa.gov/citations/20030066167 | Columbia Accident Investigation Board Report | official_report |
| STS-107 Columbia | https://www.nasa.gov/remembering-columbia-sts-107/ | NASA: Remembering the Columbia STS-107 Mission | operator_manifest |
| Ariane V88 | https://esamultimedia.esa.int/docs/esa-x-1819eng.pdf | ARIANE 5 Flight 501 Failure — Report by the Inquiry Board | official_report |
| Ariane V88 | https://www.esa.int/Newsroom/Press_Releases/Ariane_501_-_Presentation_of_Inquiry_Board_report | ESA press presentation of the Inquiry Board report | official_report |
| Starship IFT-1 | https://www.faa.gov/newsroom/faa-closes-spacex-starship-mishap-investigation | FAA Closes SpaceX Starship Mishap Investigation | official_report |
| Electron first | https://rocketlabcorp.com/missions/launches/its-a-test/ | Rocket Lab: It's a Test | operator_manifest |
| Starship IFT-5 | https://www.spacex.com/launches/starship-flight-5 | SpaceX: Starship's Fifth Flight Test | operator_manifest |
| Explorer 1 | https://www.nasa.gov/mission/explorer-1/ | NASA: Explorer 1 | operator_manifest |
| Apollo 11 | https://www.nasa.gov/mission/apollo-11/ | NASA: Apollo 11 | operator_manifest |
| Sputnik 1 | https://www.nasa.gov/history/sputnik/index.html | NASA History: Sputnik and the Dawn of the Space Age | encyclopedia |

COSPAR-assigned rows also cite NSSDCA Master Catalog object pages (`structured_catalog`), e.g. https://nssdc.gsfc.nasa.gov/nmc/spacecraft/display.action?id=1957-001B.

Seed (`just seed`) is an API/Drizzle command in a later PR. This directory is input only.
