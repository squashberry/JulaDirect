# JulaDirect Gambia delivery distance estimator

This catalogue is limited to the currently intended launch corridor: **Banjul City, Kanifing Municipality, and the supported Kombo localities**. It is not a nationwide Gambia gazetteer.

## Supported checkout areas

| Checkout area | Localities |
|---|---|
| Banjul City | Banjul |
| Kanifing Municipality | Serrekunda, Westfield, Bakau, Fajara, Kotu, Kololi, Cape Point, Kanifing, Manjai Kunda, Latrikunda Sabiji, Tallinding, Bundung, Bakoteh, Dippa Kunda, Faji Kunda, Old Jeshwang, New Jeshwang, Ebo Town |
| Kombo North | Abuko, Lamin, Sukuta, Bijilo, Brusubi, Brufut, Old Yundum, Yundum, Farato, Tanji, Busumbala |
| Kombo Central | Brikama |
| Kombo South | Sanyang, Gunjur, Tujering, Jambanjelly, Jambur |

The checkout grouping is a delivery-area selector. The estimator separately retains local-government-area and district metadata; those labels should not be collapsed into one another.

## Distance method

- Each locality has a representative reference coordinate, not a customer's exact house or seller's exact premises.
- The engine calculates straight-line distance with the Haversine formula.
- It multiplies that distance by a configurable default road factor of **1.25** to produce a planning estimate.
- Known road distances can override a pair with `routeOverridesKm`.
- Unknown localities throw `UNSUPPORTED_DELIVERY_AREA`; the engine does not infer or silently substitute a nearby town.

This is deliberately a lightweight, no-Google-Maps-API estimator. It is not live routing, traffic-aware navigation, or a guarantee of actual road kilometres. The locality reference points and road factor must be calibrated against actual courier routes before the estimate is used as the final payable delivery price.

## Public geography references

- [The Gambia Elections Act 2025 — administrative areas and constituencies](https://elections.crpgm.org/docs/elections-act-2025.pdf)
- [NAWEC Greater Banjul Area ESIA — administrative divisions and settlements](https://nawec.gm/wp-content/uploads/2020/12/GBA-Transmission-and-Distribution-Modernisation-Final-ESIA.pdf)
- [Government of The Gambia — Kombo North land-use map](https://policies.gov.gm/d/caa96c5d-5bad-11ec-9b31-029254d29bb1)
- [OpenAdminData — Gambian wards and representative coordinates](https://openadmindata.org/gm/wards/)

The reference coordinates are locality-level approximations. Do not describe the resulting distances as exact road distances.
