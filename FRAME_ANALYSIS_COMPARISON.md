# Frame analysis comparison for GH011667

All five reports cover the same 20 extracted frames. The Codex report serves as the reference for text agreement. This comparison checks the saved reports. Visual accuracy requires reviewing the source frames.

## Summary matrix

| Metric | Local (low) | Medium | High | Higher | Codex |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frames covered | 20 | 20 | 20 | 20 | 20 |
| Frames with object labels | 18 | 20 | 20 | 20 | 20 |
| Object labels reported | 30 | 240 | 240 | 240 | 204 |
| Frames with text entries | 6 | 13 | 10 | 13 | 15 |
| Text entries reported | 7 | 52 | 26 | 26 | 30 |
| Text entries shared with Codex | 5 | 5 | 5 | 6 | — |
| Frames with at least one text entry shared with Codex | 5 | 5 | 5 | 5 | — |

A text entry matches when both reports contain the same full string on the same frame after trimming, collapsing whitespace, normalizing Unicode, and ignoring case. Accents and punctuation are preserved. Repeated copies of the same normalized text on a frame count once for agreement. Report totals come from the original arrays.

## What stands out

- Higher matched six of the Codex report’s 30 text entries, up from five for high, medium, and low. All four local presets shared text with Codex on the same five frames. Higher’s additional match was `COMBE DE LA SAULIRE` on frame 3.
- High and higher each returned 26 text entries. Higher spread them across 13 frames, compared with 10 for high. On frame 4, higher returned `SALON Express` and high returned an empty text array. The Codex report read `SAULIRE Express`.
- Medium, high, and higher each returned 12 object labels per frame. The Codex report averaged 10.2 and low averaged 1.5. Labels can describe the same item at different levels of detail.
- On frames 14–19, `Les Pierres Plates` appeared only in the Codex report.

## Text by frame

Entries appear in their original report order. An em dash marks an empty text array. Select a frame filename to open the full-resolution image. The documentation copies have GPS EXIF removed for publication.

| Frame | Local (low) | Medium | High | Higher | Codex |
| --- | --- | --- | --- | --- | --- |
| [`frame_000001.jpg`](docs/GH011667/frames/frame_000001.jpg)<br><img src="docs/GH011667/frames/frame_000001.jpg" alt="frame_000001.jpg" width="160"> | 20 | 20<br>CONSE DE LA SAULURE | 20<br>DE LA SATLEE | 20<br>COURSE DE LA SAUDE<br>2018 | 20<br>COMBE DE LA SAULIRE |
| [`frame_000002.jpg`](docs/GH011667/frames/frame_000002.jpg)<br><img src="docs/GH011667/frames/frame_000002.jpg" alt="frame_000002.jpg" width="160"> | 20 | 20<br>COFFEE DE LA SOULIE | 20<br>CÔTÉ DE LA SALLE<br>5<br>10 | 20<br>COMISIÓN DE LA SALUD | 20<br>COMBE DE LA SAULIRE |
| [`frame_000003.jpg`](docs/GH011667/frames/frame_000003.jpg)<br><img src="docs/GH011667/frames/frame_000003.jpg" alt="frame_000003.jpg" width="160"> | 20<br>DE LA | 20<br>DE LA<br>1234567890 | 20<br>2]<br>COMITE DE LA SALUDE | 20<br>COMBE DE LA SAULIRE | 20<br>COMBE DE LA SAULIRE |
| [`frame_000004.jpg`](docs/GH011667/frames/frame_000004.jpg)<br><img src="docs/GH011667/frames/frame_000004.jpg" alt="frame_000004.jpg" width="160"> | — | — | — | SALON Express | SAULIRE Express |
| [`frame_000005.jpg`](docs/GH011667/frames/frame_000005.jpg)<br><img src="docs/GH011667/frames/frame_000005.jpg" alt="frame_000005.jpg" width="160"> | — | 5 | 15<br>ASULI RE<br>BROOKLYN EXPRESS<br>23 | SQUARE | SAULIRE Express<br>LA SAULIRE |
| [`frame_000006.jpg`](docs/GH011667/frames/frame_000006.jpg)<br><img src="docs/GH011667/frames/frame_000006.jpg" alt="frame_000006.jpg" width="160"> | — | 50<br>128<br>ssuline | à SAULIRE<br>Information<br>SOUTH COUNTRY | ST<br>Cell Information<br>MILDE<br>ASQUILINE | SAULIRE Express<br>LA SAULIRE<br>Accueil information<br>Welcome desk |
| [`frame_000007.jpg`](docs/GH011667/frames/frame_000007.jpg)<br><img src="docs/GH011667/frames/frame_000007.jpg" alt="frame_000007.jpg" width="160"> | — | 1<br>2 | Red cross logo on orange background<br>Text: 'RED CROSS' below logo | 10<br>2 | SAULIR… |
| [`frame_000008.jpg`](docs/GH011667/frames/frame_000008.jpg)<br><img src="docs/GH011667/frames/frame_000008.jpg" alt="frame_000008.jpg" width="160"> | — | 25<br>17 | 2<br>3<br>4<br>5 | M<br>3<br>149<br>2<br>7 | — |
| [`frame_000009.jpg`](docs/GH011667/frames/frame_000009.jpg)<br><img src="docs/GH011667/frames/frame_000009.jpg" alt="frame_000009.jpg" width="160"> | — | 1234567890 | — | — | — |
| [`frame_000010.jpg`](docs/GH011667/frames/frame_000010.jpg)<br><img src="docs/GH011667/frames/frame_000010.jpg" alt="frame_000010.jpg" width="160"> | COURCHEVEL | COURCHEVEL | COURCHEVEL | COURCHEVEL | COURCHEVEL |
| [`frame_000011.jpg`](docs/GH011667/frames/frame_000011.jpg)<br><img src="docs/GH011667/frames/frame_000011.jpg" alt="frame_000011.jpg" width="160"> | — | — | — | 678 | — |
| [`frame_000012.jpg`](docs/GH011667/frames/frame_000012.jpg)<br><img src="docs/GH011667/frames/frame_000012.jpg" alt="frame_000012.jpg" width="160"> | — | 10<br>25<br>37<br>48<br>69<br>78<br>87<br>96<br>105<br>114<br>123<br>132<br>141<br>150<br>159<br>168 | — | — | — |
| [`frame_000013.jpg`](docs/GH011667/frames/frame_000013.jpg)<br><img src="docs/GH011667/frames/frame_000013.jpg" alt="frame_000013.jpg" width="160"> | — | — | — | n | — |
| [`frame_000014.jpg`](docs/GH011667/frames/frame_000014.jpg)<br><img src="docs/GH011667/frames/frame_000014.jpg" alt="frame_000014.jpg" width="160"> | — | — | — | — | Les Pierres Plates |
| [`frame_000015.jpg`](docs/GH011667/frames/frame_000015.jpg)<br><img src="docs/GH011667/frames/frame_000015.jpg" alt="frame_000015.jpg" width="160"> | — | — | — | — | Restaurant<br>Les Pierres Plates |
| [`frame_000016.jpg`](docs/GH011667/frames/frame_000016.jpg)<br><img src="docs/GH011667/frames/frame_000016.jpg" alt="frame_000016.jpg" width="160"> | — | — | — | — | Restaurant<br>Les Pierres Plates |
| [`frame_000017.jpg`](docs/GH011667/frames/frame_000017.jpg)<br><img src="docs/GH011667/frames/frame_000017.jpg" alt="frame_000017.jpg" width="160"> | — | — | — | — | Restaurant<br>Les Pierres Plates |
| [`frame_000018.jpg`](docs/GH011667/frames/frame_000018.jpg)<br><img src="docs/GH011667/frames/frame_000018.jpg" alt="frame_000018.jpg" width="160"> | 144 | 144<br>Pepsi Biscuit | Los Pies<br>Pies | Les B<br>Pierre Pierre | Restaurant<br>Les Pierres Plates |
| [`frame_000019.jpg`](docs/GH011667/frames/frame_000019.jpg)<br><img src="docs/GH011667/frames/frame_000019.jpg" alt="frame_000019.jpg" width="160"> | — | 1<br>2<br>3<br>4<br>5<br>6<br>7<br>8<br>9<br>10<br>11<br>12<br>13<br>14<br>15<br>16 | — | — | Restaurant<br>Les Pierres Plates<br>OUVERT |
| [`frame_000020.jpg`](docs/GH011667/frames/frame_000020.jpg)<br><img src="docs/GH011667/frames/frame_000020.jpg" alt="frame_000020.jpg" width="160"> | OUVERT | OUVERT | OUVERT | Ouvert | Restaurant<br>Les Pierres Plates<br>OUVERT |

## Object labels by frame

Each cell shows the total number of labels and the first four labels in report order. Open the source reports for the full arrays.

| Frame | Local (low) | Medium | High | Higher | Codex |
| --- | --- | --- | --- | --- | --- |
| [`frame_000001.jpg`](docs/GH011667/frames/frame_000001.jpg) | **3**<br>person<br>skis<br>stop sign | **12**<br>person<br>ski<br>skis<br>helmet | **12**<br>skier in white jacket<br>ski poles<br>snowy mountain slope<br>red circular sign | **12**<br>snow-covered mountain peaks<br>blue sky<br>ski slope<br>skier in foreground | **10**<br>skier in a white jacket and black helmet<br>skier in an orange jacket<br>distant skiers<br>skis |
| [`frame_000002.jpg`](docs/GH011667/frames/frame_000002.jpg) | **3**<br>person<br>stop sign<br>skis | **12**<br>ski<br>person<br>mountain<br>snow | **12**<br>skier<br>ski poles<br>snowy mountain range<br>blue sky | **12**<br>snow-covered mountain peaks<br>blue sky<br>ski slope<br>skier in orange jacket | **10**<br>skier in a white jacket and black helmet<br>skier in an orange jacket<br>other skiers on the piste<br>skis |
| [`frame_000003.jpg`](docs/GH011667/frames/frame_000003.jpg) | **3**<br>person<br>skis<br>stop sign | **12**<br>ski<br>person<br>mountain<br>snow | **12**<br>skier in white jacket<br>snowy mountain peak<br>blue sky<br>red circular sign | **12**<br>snow-covered mountain peaks<br>blue sky<br>skier in white jacket<br>ski poles | **9**<br>two prominent skiers in white jackets and dark helmets<br>other skiers on the piste<br>skis<br>ski poles |
| [`frame_000004.jpg`](docs/GH011667/frames/frame_000004.jpg) | **2**<br>person<br>skis | **12**<br>person<br>ski<br>skis<br>snowboard | **12**<br>skier in orange suit<br>skier in dark jacket<br>ski poles<br>snowy mountain peak | **12**<br>skier in red suit<br>person in dark jacket<br>ski poles<br>snow-covered mountain slope | **12**<br>two foreground skiers in red-and-blue and black clothing<br>skis<br>ski poles<br>helmets |
| [`frame_000005.jpg`](docs/GH011667/frames/frame_000005.jpg) | **2**<br>person<br>skis | **12**<br>ski<br>skier<br>snow<br>mountain | **12**<br>skier in orange pants<br>skier in dark jacket<br>ski lift tower<br>ski lift cable | **12**<br>skiers<br>snow-covered mountain<br>ski lift towers<br>ski lift cables | **11**<br>two skiers at the left edge<br>skis<br>ski poles<br>helmets |
| [`frame_000006.jpg`](docs/GH011667/frames/frame_000006.jpg) | **0** | **12**<br>ski lift<br>snow-covered mountain<br>skier<br>ski resort building | **12**<br>snowy mountain peak<br>ski lift towers<br>cable car lines<br>wooden signpost | **12**<br>snow-covered mountain peak<br>blue sky<br>ski lift towers<br>ski lift cables | **10**<br>skiers gathered near the lift<br>lift terminal<br>steel cable support tower<br>lift cables and pulleys |
| [`frame_000007.jpg`](docs/GH011667/frames/frame_000007.jpg) | **2**<br>person<br>skis | **12**<br>person<br>ski<br>skis<br>snowboard | **12**<br>blue sky<br>snowy mountain peak<br>ski lift tower<br>skier in red suit | **12**<br>snow-covered mountain<br>blue sky<br>ski lift structure<br>person in red ski gear | **12**<br>skier in red-and-blue clothing<br>skier in black clothing bending forward<br>skis<br>ski poles |
| [`frame_000008.jpg`](docs/GH011667/frames/frame_000008.jpg) | **2**<br>person<br>skis | **12**<br>person<br>ski<br>skis<br>snowboard | **12**<br>bright sun<br>blue sky<br>snowy mountain peak<br>communication tower | **12**<br>sun<br>blue sky<br>snow-covered mountain<br>ski slope | **11**<br>two foreground skiers in red-and-blue and black clothing<br>distant skiers<br>skis<br>ski poles |
| [`frame_000009.jpg`](docs/GH011667/frames/frame_000009.jpg) | **0** | **12**<br>sun<br>sky<br>mountain<br>snow | **12**<br>bright sun<br>blue sky<br>snowy mountain peak<br>ski slope | **12**<br>sun<br>blue sky<br>snow-covered mountains<br>ski slope | **8**<br>distant skiers<br>wooden chalet<br>utility hut<br>rack of cylinders |
| [`frame_000010.jpg`](docs/GH011667/frames/frame_000010.jpg) | **1**<br>person | **12**<br>snow<br>mountain<br>sky<br>ski resort | **12**<br>snowy mountain range<br>blue sky<br>ski slope<br>skier in distance | **12**<br>snow-covered mountain range<br>blue sky<br>ski slope<br>snow grooming tracks | **7**<br>black resort sign with a snowflake emblem<br>wooden chalet at the left edge<br>orange safety netting<br>red and yellow trail marker poles |
| [`frame_000011.jpg`](docs/GH011667/frames/frame_000011.jpg) | **1**<br>person | **12**<br>ski<br>snow<br>mountain<br>skier | **12**<br>snowy mountain peak<br>blue sky<br>sunlight glare<br>ski slope | **12**<br>snow-covered mountain peaks<br>blue sky<br>ski slope<br>skier in distance | **9**<br>skier in dark clothing<br>distant skiers<br>skis<br>ski poles |
| [`frame_000012.jpg`](docs/GH011667/frames/frame_000012.jpg) | **1**<br>person | **12**<br>person<br>ski<br>skis<br>snow | **12**<br>blue sky<br>sunlight<br>snowy mountain slope<br>rocky cliff face | **12**<br>skier<br>snow-covered slope<br>mountain peak<br>blue sky | **10**<br>skier in black clothing<br>skier in red-and-blue clothing farther ahead<br>distant skiers<br>skis |
| [`frame_000013.jpg`](docs/GH011667/frames/frame_000013.jpg) | **1**<br>person | **12**<br>ski<br>person<br>snow<br>mountain | **12**<br>snowy mountain slope<br>blue sky<br>skier in red jacket<br>skier in dark jacket | **12**<br>skier<br>snow-covered mountain slope<br>ski tracks in snow<br>blue sky | **10**<br>skier in black clothing<br>skier in red-and-blue clothing<br>skiers near the chalet<br>skis |
| [`frame_000014.jpg`](docs/GH011667/frames/frame_000014.jpg) | **1**<br>person | **12**<br>person<br>ski<br>snowboard<br>skier | **12**<br>snowy mountain peak<br>blue sky<br>ski slope<br>skier in red suit | **12**<br>skier<br>snow-covered slope<br>mountains<br>ski lodge | **9**<br>foreground skier in red-and-blue clothing<br>skiers near the chalet<br>skis<br>ski poles |
| [`frame_000015.jpg`](docs/GH011667/frames/frame_000015.jpg) | **1**<br>person | **12**<br>person<br>ski<br>snow<br>mountain | **12**<br>skier in orange jacket<br>snowy mountain slope<br>ski resort building<br>blue sky | **12**<br>skier<br>snow-covered mountain<br>ski slope<br>ski tracks | **10**<br>foreground skier in red-and-blue clothing<br>skiers near the chalet<br>skis<br>ski poles |
| [`frame_000016.jpg`](docs/GH011667/frames/frame_000016.jpg) | **2**<br>person<br>skis | **12**<br>ski<br>person<br>snow<br>sun | **12**<br>bright sun<br>blue sky<br>snowy mountain peak<br>ski resort building | **12**<br>sun<br>snow-covered mountains<br>ski resort buildings<br>skier in orange pants | **10**<br>foreground skier in red-and-blue clothing<br>groups of skiers<br>skis<br>ski poles |
| [`frame_000017.jpg`](docs/GH011667/frames/frame_000017.jpg) | **2**<br>person<br>skis | **12**<br>ski<br>skier<br>snow<br>sun | **12**<br>bright sun<br>blue sky<br>snowy mountain peak<br>ski resort building | **12**<br>skier on right<br>snow-covered mountain slope<br>wooden ski lodge<br>sun in blue sky | **11**<br>skier in red-and-blue clothing at the right<br>groups of skiers<br>skis<br>ski poles |
| [`frame_000018.jpg`](docs/GH011667/frames/frame_000018.jpg) | **1**<br>person | **12**<br>snow<br>mountain<br>ski resort<br>building | **12**<br>snowy mountain peak<br>blue sky<br>sunlight glare<br>ski tracks | **12**<br>snow-covered mountains<br>blue sky<br>ski resort buildings<br>people skiing | **11**<br>multiple skiers<br>skis<br>ski poles<br>wood-and-stone restaurant chalet |
| [`frame_000019.jpg`](docs/GH011667/frames/frame_000019.jpg) | **1**<br>person | **12**<br>ski resort<br>snow-covered mountains<br>skiers<br>ski lift | **12**<br>Sun<br>Snowy mountain peak<br>Ski resort building<br>Skiers on slope | **12**<br>snow-covered mountains<br>blue sky<br>sun<br>ski resort buildings | **11**<br>skiers on the piste and beside the restaurant<br>skis<br>ski poles<br>wood-and-stone restaurant chalet |
| [`frame_000020.jpg`](docs/GH011667/frames/frame_000020.jpg) | **1**<br>person | **12**<br>ski<br>snow<br>mountain<br>building | **12**<br>sun<br>snowy mountain peak<br>ski slope<br>skiers | **12**<br>snow-covered mountain peaks<br>blue sky with sun glare<br>wooden ski lodge buildings<br>skiers on snowy slope | **13**<br>skiers in black, orange, and blue clothing on the piste<br>group of skiers by the restaurant<br>skis<br>ski poles |

## Source reports

- [Local (low)](docs/GH011667/reports/frame_analysis.local.json)
- [Medium](docs/GH011667/reports/frame_analysis.medium.json)
- [High](docs/GH011667/reports/frame_analysis.high.json)
- [Higher](docs/GH011667/reports/frame_analysis.higher.json)
- [Codex](docs/GH011667/reports/frame_analysis.json)
