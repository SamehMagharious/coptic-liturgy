"""Same hymn, different cantors (tasbeha.org 'Annual > Congregation Responses').
hymn key -> (app item id, {cantor: track file name})."""
A1 = "Cantor_Ibrahim_Ayad/1_-_Procession_of_the_Lamb"
A2 = "Cantor_Ibrahim_Ayad/2_-_Liturgy_of_the_Word"
A3 = "Cantor_Ibrahim_Ayad/3_-_Liturgy_of_the_Believers"
F, G = "Cantor_Farag_Abdelmessih", "Cantor_Gad_Lewis"

HYMNS = {
    "ten-oosht-blessing": ("blessing-hymn", {A1: "02.Hymn_of_Blessing-Ten-oo-osht", F: "01.Tenoosht.168", G: "02_Ten-o-osht.2407"}),
    "alleluia-fai-pe": ("alleluia-fai-pe", {A1: "05.Alleluia_Fai_Pe_Pi-eho-oo", F: "05.All_fai_pepi.170", G: "04_Alleluia_Fai_Pe_Pi"}),
    "alleluia-je-efmevi": ("alleluia-je-efmevi", {A1: "06.Alleluia_Je_Ef-mevee", F: "07.All_je_efmevi.172", G: "05_Alleluia_Je_Ef-mevee"}),
    "doxa-patri": ("deacon-response-offertory", {A1: "07.Dthoxa_Patri", G: "06_Zoxa_Patree"}),
    "sotis-amen": ("sotis-amen", {A2: "01.Sotees", F: "08.Sotis.174", G: "08_So-tees_-_Long"}),
    "ni-saviv": ("ni-saviv", {A2: "02.Nisavev_Teroo", F: "08.Nisaveev.173", G: "09_Ni-savev_Teroo"}),
    "tai-shori": ("tai-shori", {A2: "03.Tai-shori", F: "11.Tai_shouri.2386", G: "10_Tai-shori"}),
    "ti-shori": ("ti-shori", {A2: "04.Tee-shori", F: "09.Tishouri.175", G: "11_Tee-shori"}),
    "hitenies": ("hitenies", {A2: "05.Hymn_of_the_Intercessions", F: "12.Hiten.178", G: "12_Hetinis_-_Festive"}),
    "pi-ehmot-ghar": ("pauline-bishop", {A2: "07.Pi-ehmot_Ghar", F: "15.Piehmot_Ghar.181", G: "13_Pi-ehmot_Ghar"}),
    "apit-jeek-evol": ("catholicon", {A2: "09.Catholic_Response-Apit-jeek_Evol", F: "16.Apetjeek_Evol.351", G: "14_Apit-jeeg_Evol"}),
    "shere-ne-maria": ("praxis", {A2: "11.Praxis_Response-Shere_ne_Maria", F: "19.Shere.short.189", G: "15_Praxis_Response_-_Great"}),
    "trisagion": ("synaxarium-trisagion", {A2: "17.Hymn_of_the_Trisagion", G: "17_The_Trisagion"}),
    "gospel-response": ("gospel-response", {A2: "18.Gospel_Response", G: "20_Gospel_Response"}),
    "aspasmos-adam": ("aspasmos-adam", {A3: "05.Adam_Aspasmos-Ounof_Emmo", F: "23.Onfo_emo_maria.197", G: "22_Aspasmos_Adam_-_Onof_Emo"}),
    "hiten-ni-presvia": ("hiten-ni-presvia", {A3: "08.Hiten_Epresvia-St.Basil", G: "24_Hiteni_Epres-veia"}),
    "aspasmos-watos": ("aspasmos-watos", {A3: "10.Watos_Aspasmos-Epchois", F: "25.Epshois.217", G: "28_Aspasmos_Watos_-_Ep-shois_Efnouti"}),
    "ni-cherubim": ("ni-cherubim", {A3: "14.Ni-sherubim", G: "30_Ni-Sherobim"}),
    "erepou-esmou": ("erepou-esmou", {A3: "36.Ere_Pou-esmo", G: "49_Erepo_Esmo"}),
    "ospereen": ("hos-een", {A3: "38.Ospereen", G: "51_Os-parin"}),
    "psalm-150": ("psalm-150", {A3: "56.Psalm_150", G: "69_Psalm_150"}),
    "pi-oik": ("bi-oik", {A3: "57.Pi-oik.2241", F: "30.Pioik.1220", G: "71_Pi-iok.2240"}),
}
CANTORS = {A1: "ayad", A2: "ayad", A3: "ayad", F: "farag", G: "gad"}
