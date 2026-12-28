# Demo data

Believable content for an empty Ecolink: 23 residents, 8 organizations, 47 reports, 11 campaigns and 9 gifts around
Ho Chi Minh City. People and organizations are made up; the texts were written for this seed.

| File | What it is |
|------|------------|
| `people.mjs`, `reports.mjs`, `campaigns.mjs`, `gifts.mjs`, `images.json` | The source data |
| `generate.mjs` | Builds `sql/` from it and stops when something does not add up |
| `sql/<db>.sql`, `sql/<db>.remove.sql` | Adds the rows / removes exactly those rows |

## Run

Each file goes to its own database, in one transaction. The migrations must be applied first, including
`20261228100000_report_condition` in incidentdb. identitydb needs the role `USER`; rewarddb needs its active point rule.

```bash
psql "$IDENTITY_DATABASE_URL" -1 -v ON_ERROR_STOP=1 -f scripts/demo-data/sql/identity.sql
psql "$INCIDENT_DATABASE_URL" -1 -v ON_ERROR_STOP=1 -f scripts/demo-data/sql/incident.sql
psql "$REWARD_DATABASE_URL"   -1 -v ON_ERROR_STOP=1 -f scripts/demo-data/sql/reward.sql
```

Running it again changes nothing. To take the data out, run the three `.remove.sql` files the same way.
After editing the source data: `node scripts/demo-data/generate.mjs`. Remove the old rows before applying changed
ones, because existing rows are never updated.

## Good to know

- Nothing is written to the outbox and job tables, and reminder columns are filled in as "already sent", so the workers
  have nothing to send for these rows.
- Demo users have no password, so nobody can sign in as them. Their addresses are under `@demo.ecolink.id.vn`; a password
  reset would send mail there, so keep that domain without a mailbox.
- Dates are fixed around 28 December 2026. The lifecycle job moves the upcoming and ongoing campaigns along as time passes,
  and the open vote of "Giữ kênh Hàng Bàng không rác" ends on 31 January 2027.
- Removal only knows its own rows. If real users reacted to demo content (a report in a demo campaign, a gift order),
  look at those rows first: some are removed along with the demo row, others make the script stop without changing anything.

## Image credits

All pictures are hosted by Wikimedia Commons under a free licence and are shown resized. Some report photos were taken in
other countries of the region; they illustrate the text and do not show the actual place.

| Key | File | Author | Licence |
|-----|------|--------|---------|
| `60042501` | [Bãi biển Cửa Đại.jpg](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_C%E1%BB%ADa_%C4%90%E1%BA%A1i.jpg) | AJ Oswald | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |
| `98800021` | [Đường ven biển Vũng Tàu.jpg](https://commons.wikimedia.org/wiki/File:%C4%90%C6%B0%E1%BB%9Dng_ven_bi%E1%BB%83n_V%C5%A9ng_T%C3%A0u.jpg) | Bùi Thụy Đào Nguyên | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `223ed42a` | [Dirty estero (drain) in Manila, Philippines (3486251054).jpg](https://commons.wikimedia.org/wiki/File:Dirty_estero_%28drain%29_in_Manila,_Philippines_%283486251054%29.jpg) | SuSanA Secretariat | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `127f5db9` | [Clutter of garbage in the lake.jpg](https://commons.wikimedia.org/wiki/File:Clutter_of_garbage_in_the_lake.jpg) | Philsacor | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `cc2ba5c3` | [Around West Lake (Ho Tay) 25.jpg](https://commons.wikimedia.org/wiki/File:Around_West_Lake_%28Ho_Tay%29_25.jpg) | Amenoc | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `54c3a38c` | [Trash problem on Perhentian Kecil beach.JPG](https://commons.wikimedia.org/wiki/File:Trash_problem_on_Perhentian_Kecil_beach.JPG) | Colocho | [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5) |
| `4782fc75` | [Asus zenfone 2 photography.jpg](https://commons.wikimedia.org/wiki/File:Asus_zenfone_2_photography.jpg) | Jayarjamero | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `4da631fa` | [1447Arterial Road Navotas City 35.jpg](https://commons.wikimedia.org/wiki/File:1447Arterial_Road_Navotas_City_35.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `b7f9eb59` | [Unnamed river with trash in Kim Mã, Hanoi.jpg](https://commons.wikimedia.org/wiki/File:Unnamed_river_with_trash_in_Kim_M%C3%A3,_Hanoi.jpg) | Karel Bilek | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `0fc65683` | [2125Bustos-Baliuag rivers, grasslands, trees, constructions 06.jpg](https://commons.wikimedia.org/wiki/File:2125Bustos-Baliuag_rivers,_grasslands,_trees,_constructions_06.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `71363df5` | [Pile of garbage along the Code River, as viewed from near Prawirodirjan - North.jpg](https://commons.wikimedia.org/wiki/File:Pile_of_garbage_along_the_Code_River,_as_viewed_from_near_Prawirodirjan_-_North.jpg) | Crisco 1492 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `362c1ca8` | [1590Bustos Bacao Rampa Irrigation Park 50.jpg](https://commons.wikimedia.org/wiki/File:1590Bustos_Bacao_Rampa_Irrigation_Park_50.jpg) | JFVelasquez Floro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `90f4fb0c` | [Kênh, 364 Thái Hà, Hà Nội 001.JPG](https://commons.wikimedia.org/wiki/File:K%C3%AAnh,_364_Th%C3%A1i_H%C3%A0,_H%C3%A0_N%E1%BB%99i_001.JPG) | Phan Minh Tuấn | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `c6315882` | [0062Bulacan Province during modified enhanced community quarantine 24.jpg](https://commons.wikimedia.org/wiki/File:0062Bulacan_Province_during_modified_enhanced_community_quarantine_24.jpg) | JFVelasquez Floro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `e4b6a608` | [Waste in the street in Bangkok.jpg](https://commons.wikimedia.org/wiki/File:Waste_in_the_street_in_Bangkok.jpg) | Krzysztof Golik | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `7bb61630` | [Bali river waste.jpg](https://commons.wikimedia.org/wiki/File:Bali_river_waste.jpg) | DayakSibiriak | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `4e2b0fa6` | [Sampah sugai.jpg](https://commons.wikimedia.org/wiki/File:Sampah_sugai.jpg) | Serenity | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `9dec7410` | [Phnom Penh Rubbish.jpg](https://commons.wikimedia.org/wiki/File:Phnom_Penh_Rubbish.jpg) | Photogoddle | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `a1be35a6` | [Bronevaya ul 6 obochiny.jpg](https://commons.wikimedia.org/wiki/File:Bronevaya_ul_6_obochiny.jpg) | 13243546A | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `3fc5a60c` | [Sampah laut di Probolinggo.jpg](https://commons.wikimedia.org/wiki/File:Sampah_laut_di_Probolinggo.jpg) | Pinerineks | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `98814c94` | [Beach of bantayan 2017 garbage 2.jpg](https://commons.wikimedia.org/wiki/File:Beach_of_bantayan_2017_garbage_2.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `e2543eb8` | [Beach of bantayan 2017 garbage.jpg](https://commons.wikimedia.org/wiki/File:Beach_of_bantayan_2017_garbage.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `0e20e896` | [8549Effects (floods) of Typhoon Goni (2020) in Santa Maria, Macabebe 49.jpg](https://commons.wikimedia.org/wiki/File:8549Effects_%28floods%29_of_Typhoon_Goni_%282020%29_in_Santa_Maria,_Macabebe_49.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `a2399458` | [1986General Alejo Santos Bridge Bustos Baliuag rivers, grasslands, trees 48.jpg](https://commons.wikimedia.org/wiki/File:1986General_Alejo_Santos_Bridge_Bustos_Baliuag_rivers,_grasslands,_trees_48.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `42e2f179` | [1986General Alejo Santos Bridge Bustos Baliuag rivers, grasslands, trees 55.jpg](https://commons.wikimedia.org/wiki/File:1986General_Alejo_Santos_Bridge_Bustos_Baliuag_rivers,_grasslands,_trees_55.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `e53d9010` | [Construction waste HK.jpg](https://commons.wikimedia.org/wiki/File:Construction_waste_HK.jpg) | Waydwaid | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| `d347ab3f` | [Maligaya Bridge Creek 04.jpg](https://commons.wikimedia.org/wiki/File:Maligaya_Bridge_Creek_04.jpg) | Zarate123 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `f5b54469` | [Near Yangon Railway Route (Myanmar) (28300643523).jpg](https://commons.wikimedia.org/wiki/File:Near_Yangon_Railway_Route_%28Myanmar%29_%2828300643523%29.jpg) | Sasha India | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `e0e8f385` | [9925Views of Santa Ines irrigation canals 04.jpg](https://commons.wikimedia.org/wiki/File:9925Views_of_Santa_Ines_irrigation_canals_04.jpg) | JFVelasquez Floro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `9f2e600e` | [Stream near Ho Tay 08.jpg](https://commons.wikimedia.org/wiki/File:Stream_near_Ho_Tay_08.jpg) | Amenoc | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `b5f10a86` | [Boeung Kak Lake Environmental Impact.JPG](https://commons.wikimedia.org/wiki/File:Boeung_Kak_Lake_Environmental_Impact.JPG) | Eerling | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `69324aef` | [AA 2 polluted water Talisay City Cebu d.jpg](https://commons.wikimedia.org/wiki/File:AA_2_polluted_water_Talisay_City_Cebu_d.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `88f37092` | [AA 2 polluted water Talisay City Cebu g.jpg](https://commons.wikimedia.org/wiki/File:AA_2_polluted_water_Talisay_City_Cebu_g.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `79282e89` | [09227jfHonorio Lopez Bridge Infanta Barangays Estero Vitas Station Tondo, Manilafvf 34.jpg](https://commons.wikimedia.org/wiki/File:09227jfHonorio_Lopez_Bridge_Infanta_Barangays_Estero_Vitas_Station_Tondo,_Manilafvf_34.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `0e0983e0` | [0122jfR-33 Bridge I Estero de Vitas Marcos Road Balut Tondo Manilafvf.jpg](https://commons.wikimedia.org/wiki/File:0122jfR-33_Bridge_I_Estero_de_Vitas_Marcos_Road_Balut_Tondo_Manilafvf.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `26a0c5f8` | [Water Pollution with Trash Disposal of Waste at the Garbage Beach.jpg](https://commons.wikimedia.org/wiki/File:Water_Pollution_with_Trash_Disposal_of_Waste_at_the_Garbage_Beach.jpg) | epSos.de | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `5106c9f3` | [Haruhay resort Mactan Cebu Philippines - garbage.jpg](https://commons.wikimedia.org/wiki/File:Haruhay_resort_Mactan_Cebu_Philippines_-_garbage.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `0db8fcb6` | [Garbage on Bohol.jpg](https://commons.wikimedia.org/wiki/File:Garbage_on_Bohol.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `098b5ce3` | [Creek Water Pollution.jpg](https://commons.wikimedia.org/wiki/File:Creek_Water_Pollution.jpg) | global water forum | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `0e49b7e2` | [Scrap metal in Vietnam (25151817287).jpg](https://commons.wikimedia.org/wiki/File:Scrap_metal_in_Vietnam_%2825151817287%29.jpg) | Vinnie Cartabiano | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `7921489c` | [Igreja Velha, São Roque, Funchal - 26 Jan 2012 - SDC15381.JPG](https://commons.wikimedia.org/wiki/File:Igreja_Velha,_S%C3%A3o_Roque,_Funchal_-_26_Jan_2012_-_SDC15381.JPG) | PESP/ Wikimedia | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `2689a0ca` | [Cấm đổ rác, 364 Thái Hà, Hà Nội 001.JPG](https://commons.wikimedia.org/wiki/File:C%E1%BA%A5m_%C4%91%E1%BB%95_r%C3%A1c,_364_Th%C3%A1i_H%C3%A0,_H%C3%A0_N%E1%BB%99i_001.JPG) | Phan Minh Tuấn | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `c7cde03a` | [Kênh, 364 Thái Hà, Hà Nội 002.JPG](https://commons.wikimedia.org/wiki/File:K%C3%AAnh,_364_Th%C3%A1i_H%C3%A0,_H%C3%A0_N%E1%BB%99i_002.JPG) | Phan Minh Tuấn | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `8704d286` | [190Views of Sipat irrigation canals 38.jpg](https://commons.wikimedia.org/wiki/File:190Views_of_Sipat_irrigation_canals_38.jpg) | JFVelasquez Floro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `58cd6c5d` | [Waste heap burning against a concrete block wall,Nyohini,Tamale-Ghana,2026.png](https://commons.wikimedia.org/wiki/File:Waste_heap_burning_against_a_concrete_block_wall,Nyohini,Tamale-Ghana,2026.png) | Dinnani Hamdia | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `cc3c0bff` | [Trash Collection in The Old French Quarter, Vietnam.jpg](https://commons.wikimedia.org/wiki/File:Trash_Collection_in_The_Old_French_Quarter,_Vietnam.jpg) | Bdotsontfa | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `43bd0245` | [Rato en strateto en Hanojo.jpg](https://commons.wikimedia.org/wiki/File:Rato_en_strateto_en_Hanojo.jpg) | RG72 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `2e4b3d07` | [Piles of rubbish on the Puruih beach.JPG](https://commons.wikimedia.org/wiki/File:Piles_of_rubbish_on_the_Puruih_beach.JPG) | SpartacksCompatriot | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `5109abe1` | [Garbage bantayan 2017.jpg](https://commons.wikimedia.org/wiki/File:Garbage_bantayan_2017.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `f9772836` | [0062Bulacan Province during modified enhanced community quarantine 23.jpg](https://commons.wikimedia.org/wiki/File:0062Bulacan_Province_during_modified_enhanced_community_quarantine_23.jpg) | JFVelasquez Floro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `b7e802b5` | [1986General Alejo Santos Bridge Bustos Baliuag rivers, grasslands, trees 49.jpg](https://commons.wikimedia.org/wiki/File:1986General_Alejo_Santos_Bridge_Bustos_Baliuag_rivers,_grasslands,_trees_49.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `09be5169` | [Nhieu Loc-Thi Nghe canal from Bridge 1.jpg](https://commons.wikimedia.org/wiki/File:Nhieu_Loc-Thi_Nghe_canal_from_Bridge_1.jpg) | Magicknight94 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| `620b07e2` | [NhieuLoc-ThiNghe canal from Bridge 8.jpg](https://commons.wikimedia.org/wiki/File:NhieuLoc-ThiNghe_canal_from_Bridge_8.jpg) | Magicknight94 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `04391b08` | [NhieuLoc-ThiNghe canal from Bridge 9.jpg](https://commons.wikimedia.org/wiki/File:NhieuLoc-ThiNghe_canal_from_Bridge_9.jpg) | Magicknight94 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `fd72d3d7` | [Bãi biển Long Hải.JPG](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_Long_H%E1%BA%A3i.JPG) | Prenn | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `2a1a4ce1` | [Bãi biển Ninh Chữ.JPG](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_Ninh_Ch%E1%BB%AF.JPG) | Phương Huy at Vietnamese Wikipedia | Public domain |
| `356de45b` | [Cleaning beach Bantayan 2017 Santa Fe.jpg](https://commons.wikimedia.org/wiki/File:Cleaning_beach_Bantayan_2017_Santa_Fe.jpg) | Øyvind Holmstad | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `cccfffde` | [Thanh Da Canal Bank.jpg](https://commons.wikimedia.org/wiki/File:Thanh_Da_Canal_Bank.jpg) | Unpear | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `86957b55` | [Thanh Da Canal Southern.jpg](https://commons.wikimedia.org/wiki/File:Thanh_Da_Canal_Southern.jpg) | Unpear | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `7c1d0407` | [Thanh Da Canal Northern.jpg](https://commons.wikimedia.org/wiki/File:Thanh_Da_Canal_Northern.jpg) | Unpear | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `dc663967` | [Kênh Hàng Bàng 06 2022 5.jpg](https://commons.wikimedia.org/wiki/File:K%C3%AAnh_H%C3%A0ng_B%C3%A0ng_06_2022_5.jpg) | Lacessori | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `05e629f7` | [Kênh Hàng Bàng 06 2022 1.jpg](https://commons.wikimedia.org/wiki/File:K%C3%AAnh_H%C3%A0ng_B%C3%A0ng_06_2022_1.jpg) | Lacessori | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `2c439909` | [Rạch Thị Nghè.jpg](https://commons.wikimedia.org/wiki/File:R%E1%BA%A1ch_Th%E1%BB%8B_Ngh%C3%A8.jpg) | Bùi Thụy Đào Nguyên | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `cda55423` | [Kenh Nhieu Loc, Hoang sa, Phu nhuan , hcmvn - panoramio.jpg](https://commons.wikimedia.org/wiki/File:Kenh_Nhieu_Loc,_Hoang_sa,_Phu_nhuan_,_hcmvn_-_panoramio.jpg) | trungydang | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| `fe005dda` | [Bãi biển Cần Giờ.JPG](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_C%E1%BA%A7n_Gi%E1%BB%9D.JPG) | Prenn | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `47ecbcbf` | [The temple beside the canal.jpg](https://commons.wikimedia.org/wiki/File:The_temple_beside_the_canal.jpg) | Viet Phi | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `00d62a68` | [Kênh Tẻ 2021.jpg](https://commons.wikimedia.org/wiki/File:K%C3%AAnh_T%E1%BA%BB_2021.jpg) | Unpear | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `eda8d333` | [Nhieu Loc Thi Nghe 2020.jpg](https://commons.wikimedia.org/wiki/File:Nhieu_Loc_Thi_Nghe_2020.jpg) | Magicknight94 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `65f8fc7f` | [Doi Canal from Ba Tang Bridge.jpg](https://commons.wikimedia.org/wiki/File:Doi_Canal_from_Ba_Tang_Bridge.jpg) | Unpear | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `ee27d3e6` | [NhieuLoc-ThiNghe canal from Bridge 5.jpg](https://commons.wikimedia.org/wiki/File:NhieuLoc-ThiNghe_canal_from_Bridge_5.jpg) | Magicknight94 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `067d21fa` | [Kênh Hàng Bàng 2.jpg](https://commons.wikimedia.org/wiki/File:K%C3%AAnh_H%C3%A0ng_B%C3%A0ng_2.jpg) | Lacessori | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `1a9bdd77` | [Kenh te, phuong Tân Hưng, Quận 7, TPHCM, Việt Nam - panoramio.jpg](https://commons.wikimedia.org/wiki/File:Kenh_te,_phuong_T%C3%A2n_H%C6%B0ng,_Qu%E1%BA%ADn_7,_TPHCM,_Vi%E1%BB%87t_Nam_-_panoramio.jpg) | trungydang | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| `55b065f4` | [Chi Linh Park Hanoi (35148).jpg](https://commons.wikimedia.org/wiki/File:Chi_Linh_Park_Hanoi_%2835148%29.jpg) | JakobHosp | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| `f690cadf` | [Kvartalo borde de kanalo Nhieu Loc-Thi Nghe en distrikto Binh Thanh (Ho-Ĉi-Min-urbo) 01.jpg](https://commons.wikimedia.org/wiki/File:Kvartalo_borde_de_kanalo_Nhieu_Loc-Thi_Nghe_en_distrikto_Binh_Thanh_%28Ho-%C4%88i-Min-urbo%29_01.jpg) | RG72 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `4b987f36` | [Caracterización en playas.jpg](https://commons.wikimedia.org/wiki/File:Caracterizaci%C3%B3n_en_playas.jpg) | Paisaje Limpio | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `db4d70c7` | [Earth-day-cleanup-reusable-cotton-bags-ocean-blue-project.jpg](https://commons.wikimedia.org/wiki/File:Earth-day-cleanup-reusable-cotton-bags-ocean-blue-project.jpg) | Ocean Blue Project, Inc. | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `b86cb061` | [Kênh Hàng Bàng 06 2022 7.jpg](https://commons.wikimedia.org/wiki/File:K%C3%AAnh_H%C3%A0ng_B%C3%A0ng_06_2022_7.jpg) | Lacessori | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `a9dcf199` | [Bãi biển Sầm Sơn.JPG](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_S%E1%BA%A7m_S%C6%A1n.JPG) | Nguyễn Thanh Quang | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `28b4702f` | [Bãi biển Nam Phố.jpg](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_Nam_Ph%E1%BB%91.jpg) | Bùi Thụy Đào Nguyên | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `f0997642` | [Between Shore and Sea.jpg](https://commons.wikimedia.org/wiki/File:Between_Shore_and_Sea.jpg) | Domzjuniorwildlife | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `7e317e26` | [Bải biển Cửa lắp, dương Đông ,phú quốc , vietnam - panoramio.jpg](https://commons.wikimedia.org/wiki/File:B%E1%BA%A3i_bi%E1%BB%83n_C%E1%BB%ADa_l%E1%BA%AFp,_d%C6%B0%C6%A1ng_%C4%90%C3%B4ng_,ph%C3%BA_qu%E1%BB%91c_,_vietnam_-_panoramio.jpg) | trungydang | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| `6f4007af` | [Bãi biển Hồng Vàn.jpg](https://commons.wikimedia.org/wiki/File:B%C3%A3i_bi%E1%BB%83n_H%E1%BB%93ng_V%C3%A0n.jpg) | Phuotcafe | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `2e8ad0c9` | [History museum of Truskavets 055.jpg](https://commons.wikimedia.org/wiki/File:History_museum_of_Truskavets_055.jpg) | Andrey Butko | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `61ffab3b` | [Ca-Phe-Rang-Xay-Tai-Nha.jpg](https://commons.wikimedia.org/wiki/File:Ca-Phe-Rang-Xay-Tai-Nha.jpg) | Levanhieupq12 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `6308d90d` | [Cafe Quốc Hùng ng4th9n2022 (cà phê phin đang pha) (2).jpg](https://commons.wikimedia.org/wiki/File:Cafe_Qu%E1%BB%91c_H%C3%B9ng_ng4th9n2022_%28c%C3%A0_ph%C3%AA_phin_%C4%91ang_pha%29_%282%29.jpg) | Phương Huy | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `2d6ed770` | ['Giant Exhibition Magma' coleus IMG 0885.jpg](https://commons.wikimedia.org/wiki/File:%27Giant_Exhibition_Magma%27_coleus_IMG_0885.jpg) | Macdon | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `f92c6b51` | [5904Farm Ready Seedling Facility East West Seed Philippines 02.jpg](https://commons.wikimedia.org/wiki/File:5904Farm_Ready_Seedling_Facility_East_West_Seed_Philippines_02.jpg) | Judgefloro | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `eeccc379` | [A Vermi compost.JPG](https://commons.wikimedia.org/wiki/File:A_Vermi_compost.JPG) | Thamizhpparithi Maari | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `a42479a4` | [Grannysquaretote.jpg](https://commons.wikimedia.org/wiki/File:Grannysquaretote.jpg) | Durova | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `46d066a8` | [Zealand 2017-12-02 (25376742248).jpg](https://commons.wikimedia.org/wiki/File:Zealand_2017-12-02_%2825376742248%29.jpg) | Guillaume Baviere from Uppsala, Sweden | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |
| `2e13173f` | [04-QWSTION-FLAP-TOTE-SMALL-SAND-FRONT.jpg](https://commons.wikimedia.org/wiki/File:04-QWSTION-FLAP-TOTE-SMALL-SAND-FRONT.jpg) | QWSTION | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `logo-tree` | [Deus tree icon.svg](https://commons.wikimedia.org/wiki/File:Deus_tree_icon.svg) | Ranjithsiji | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `logo-turtle` | [Antu kturtle.svg](https://commons.wikimedia.org/wiki/File:Antu_kturtle.svg) | Fabián Alexis | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `logo-seaturtle` | [Vector turtle.svg](https://commons.wikimedia.org/wiki/File:Vector_turtle.svg) | Clker-Free-Vector-Images on Pixabay | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| `logo-fish` | [Iconol blue fish.svg](https://commons.wikimedia.org/wiki/File:Iconol_blue_fish.svg) | Anpang | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| `logo-hand` | [Mano con fondo verde 2.svg](https://commons.wikimedia.org/wiki/File:Mano_con_fondo_verde_2.svg) | Luisedwin2105 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `logo-lotus-green` | [Lotus 08.svg](https://commons.wikimedia.org/wiki/File:Lotus_08.svg) | Persia | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `logo-lotus-gold` | [Lotus 14.svg](https://commons.wikimedia.org/wiki/File:Lotus_14.svg) | Persia | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `logo-bicycle` | [Wikivoyage-icon-bicycle-trail.svg](https://commons.wikimedia.org/wiki/File:Wikivoyage-icon-bicycle-trail.svg) | NPS Graphics, converted by User:ZyMOS | Public domain |
