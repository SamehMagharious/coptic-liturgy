"""Ground truth: which app items each recorded track covers (from the track names + liturgy order).

`content=False` marks tracks whose words are not in the app (readings of the day,
St. Gregory's liturgy, a seasonal fraction): a good locator should abstain or point nearby.
"""
INT = ["int-peace", "int-fathers", "int-place", "int-mercy", "int-waters", "int-seeds", "int-airs", "int-raise", "int-oblations"]
GOSPEL_CREED = ["gospel-response", "litany-peace", "litany-fathers", "litany-assemblies", "creed"]
RECON = ["reconciliation", "aspasmos-adam", "aspasasthe", "hiten-ni-presvia"]

LABELS = {
    ("ayad", "01.Trisagion_Hymn.mp3"): (["synaxarium-trisagion"], True),
    ("ayad", "02.Psalm_n_Gospel.mp3"): (["gospel-litany", "gospel"], False),
    ("ayad", "03.Gospel_Response-Creed.mp3"): (GOSPEL_CREED, True),
    ("ayad", "04.Reconciliation_Prayer.mp3"): (RECON, True),
    ("ayad", "05.Anaphora.mp3"): (["axion", "aspasmos-watos", "ni-cherubim"], True),
    ("ayad", "06.Watos_Aspasmos-O_Lord_of_powers.mp3"): (["aspasmos-watos", "ni-cherubim"], True),
    ("ayad", "07.Agios.mp3"): (["ni-cherubim", "agios-anaphora", "incarnation"], True),
    ("ayad", "08.Institution_Narrative.mp3"): (["incarnation", "resurrection", "institution", "signing-bread", "signing-cup", "amen-ton-thanaton"], True),
    ("ayad", "09.Therefore,_as_we_also_commemorate.mp3"): (["amen-ton-thanaton", "epiclesis", "make-us-worthy"], True),
    ("ayad", "10.7_Short_Litanies.mp3"): (["make-us-worthy"] + INT, True),
    ("ayad", "11.Commemoration.mp3"): (["commemoration", "diptych", "pi-nishti", "erepou-esmou"], True),
    ("ayad", "12.Those_O_Lord.mp3"): (["hos-een", "lead-us"], True),
    ("ayad", "13.Intro_of_the_Fraction.mp3"): (["lead-us", "thanksgiving-again", "holy-body", "fraction"], True),
    ("ayad", "14.Fraction.mp3"): (["fraction", "lords-prayer"], True),
    ("hedra", "01.Trisagion_Litany-Gospel.mp3"): (["synaxarium-trisagion", "gospel-litany", "gospel"], True),
    ("hedra", "02.Psalm_n_Gospel.mp3"): (["gospel-litany", "gospel"], False),
    ("hedra", "03.Gospel_Response-Creed.mp3"): (GOSPEL_CREED, True),
    ("hedra", "04.Reconciliation.mp3"): (RECON, True),
    ("hedra", "05.Anaphora.mp3"): (["axion", "aspasmos-watos", "ni-cherubim"], True),
    ("hedra", "06.Agios,Agios,Agios.mp3"): (["ni-cherubim", "agios-anaphora", "incarnation", "resurrection"], True),
    ("hedra", "07.Institution.mp3"): (["incarnation", "resurrection", "institution", "signing-bread", "signing-cup", "amen-ton-thanaton", "epiclesis"], True),
    ("hedra", "08.Litanies.mp3"): (["epiclesis", "make-us-worthy"] + INT, True),
    ("hedra", "09.Commemoration.mp3"): (["commemoration", "diptych", "pi-nishti", "erepou-esmou", "hos-een", "lead-us"], True),
    ("hedra", "10.O_Master-St.Gregory.mp3"): ([], False),
    ("hedra", "11.Fraction-Apostles Fast.mp3"): (["thanksgiving-again", "holy-body", "fraction", "lords-prayer"], False),
    ("hedra", "12.Confession.mp3"): (["lords-prayer", "awashy", "ta-agia", "soma-agion", "confession", "deacon-confession", "distribution"], True),
}

# Fr. Anthony Hanna, St. Basil Liturgy in English (tasbeha.org)
EN = "english"
LABELS.update({
    (EN, "01.Kerie_Leison.mp3"): (["choosing-lamb", "lamb-procession"], True),
    (EN, "02.The_Offertory.mp3"): (["lamb-procession", "alleluia-fai-pe", "alleluia-je-efmevi", "signing-lamb", "deacon-response-offertory", "thanksgiving"], True),
    (EN, "03.Absolution_of_the_Servants.mp3"): (["thanksgiving", "sotis-amen", "offertory-prayer", "absolution-servants"], True),
    (EN, "04.Saved,_Tai_Shouri.mp3"): (["sotis-amen", "absolution-servants", "pauline-incense", "tai-shori", "ti-shori"], True),
    (EN, "05.Hymn_of_the_Intercessions.mp3"): (["hitenies"], True),
    (EN, "06.Litany_for_the_Gospel.mp3"): (["synaxarium-trisagion", "gospel-litany"], True),
    (EN, "07.Psalm_n_Gospel.mp3"): (["gospel-litany", "gospel"], False),
    (EN, "08.Orthodox_Creed.mp3"): (GOSPEL_CREED, True),
    (EN, "09.Reconciliation_Prayer.mp3"): (["reconciliation"], True),
    (EN, "10.Adam_Aspasmos-Rejoice_O_Mary.mp3"): (["reconciliation", "aspasmos-adam"], True),
    (EN, "11.Greet_one_another,_Through_the_intercessions_.mp3"): (["aspasasthe", "hiten-ni-presvia"], True),
    (EN, "12.Anaphora.mp3"): (["axion", "aspasmos-watos", "ni-cherubim"], True),
    (EN, "13.Agios.mp3"): (["ni-cherubim", "agios-anaphora", "incarnation", "resurrection"], True),
    (EN, "14.Institution_Narrative.mp3"): (["incarnation", "resurrection", "institution", "signing-bread", "signing-cup", "amen-ton-thanaton"], True),
    (EN, "15.Therefore,_as_we_also_commemorate.mp3"): (["amen-ton-thanaton", "epiclesis", "make-us-worthy"], True),
    (EN, "16.Seven_Short_Litanies.mp3"): (["make-us-worthy"] + INT, True),
    (EN, "17.Commemoration.mp3"): (["commemoration", "diptych", "pi-nishti", "erepou-esmou", "hos-een", "lead-us"], True),
    (EN, "18.Intro_to_the_Fraction.mp3"): (["hos-een", "lead-us", "thanksgiving-again", "holy-body", "fraction"], True),
    (EN, "19.Fraction-O_Master,_Lord_our_God.mp3"): (["fraction", "lords-prayer"], True),
    (EN, "20.Confession.mp3"): (["lords-prayer", "awashy", "ta-agia", "soma-agion", "confession", "deacon-confession"], True),
    (EN, "21.Psalm_150.mp3"): (["distribution", "psalm-150"], True),
    (EN, "22.Ek-esmaro-oot.mp3"): (["psalm-150", "bi-oik"], False),
    (EN, "23.Pi-oik.mp3"): (["bi-oik"], True),
    (EN, "24.Conclusion.mp3"): (["after-communion", "dismissal"], True),
})
