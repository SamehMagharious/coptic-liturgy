"""Build content/liturgies/st-basil.json from the draft extracted from st-takla.org.

This is a ONE-TIME BOOTSTRAP. After the first build, the JSON file in
content/liturgies/ is the source of truth and is edited directly (and
validated by `npm test`). Re-running this script would overwrite manual edits.

Usage: python3 -I build_content.py <draft.json> <out.json>
"""
import json
import re
import sys

# --------------------------------------------------------------------------
# Conditions. Tags are produced by src/domain/calendar/context.ts
# --------------------------------------------------------------------------
C = {
    "nonFast": {"none": ["fast-weekday"], "label": {"en": "Sat, Sun, feasts & non-fasting days", "ar": "السبوت والآحاد والأعياد وأيام الإفطار"}},
    "fastWeekdayNotLent": {"all": ["fast-weekday"], "none": ["lent-weekday"], "label": {"en": "Fasting weekdays (except Great Lent weekdays)", "ar": "أيام الأصوام عدا السبوت والآحاد (ما عدا أيام الصوم الكبير)"}},
    "lentWeekday": {"all": ["lent-weekday"], "label": {"en": "Great Lent weekdays", "ar": "أيام الصوم الكبير (عدا السبوت والآحاد)"}},
    "taiShori": {"none": ["fast-weekday", "great-lent", "feast-cross"], "label": {"en": "Sat, Sun, feasts & non-fasting days", "ar": "السبوت والآحاد والأعياد وأيام الإفطار"}},
    "tiShori": {"any": ["fast-weekday", "great-lent", "feast-cross"], "none": ["lent-weekday"], "label": {"en": "Fasting days, Lent weekends & Feasts of the Cross", "ar": "أيام الأصوام وسبوت وآحاد الصوم الكبير وعيدي الصليب"}},
    "bishop": {"all": ["bishop"], "label": {"en": "When a bishop / the Pope is present", "ar": "في حضور الأب البطريرك أو أحد الأساقفة"}},
    "monastery": {"all": ["monastery"], "label": {"en": "In monasteries", "ar": "في الأديرة"}},
    "notMonastery": {"none": ["monastery"], "label": {"en": "In parish churches", "ar": "في الكنائس"}},
    "adam": {"any": ["adam-days", "feast-mary"], "label": {"en": "Adam days (Sun–Tue) & feasts of St. Mary", "ar": "الأيام الآدام (الأحد – الثلاثاء) وأعياد العذراء"}},
    "watos": {"any": ["watos-days"], "label": {"en": "Watos days (Wed–Sat)", "ar": "الأيام الواطس (الأربعاء – السبت)"}},
    "waters": {"all": ["agri-waters"], "label": {"en": "Nile season (Paoni 12 – Paopi 9)", "ar": "من 12 بؤونة إلى 9 بابة"}},
    "seeds": {"all": ["agri-seeds"], "label": {"en": "Sowing season (Paopi 10 – Tobi 10)", "ar": "من 10 بابة إلى 10 طوبة"}},
    "airs": {"all": ["agri-airs"], "label": {"en": "Harvest season (Tobi 11 – Paoni 11)", "ar": "من 11 طوبة إلى 11 بؤونة"}},
    "sunday": {"all": ["sun"], "label": {"en": "Sundays", "ar": "الآحاد"}},
    "notSunday": {"none": ["sun"], "label": {"en": "Other days (annual)", "ar": "الأيام السنوية"}},
}

ROLE_FIX = {"None": None}


def clean(s: str) -> str:
    s = s.replace("*", "").replace("‏", "").replace("‎", "")
    s = re.sub(r"[ \t]{2,}", " ", s)
    s = re.sub(r"\s+([.:،,])", r"\1", s)
    return s.strip()


def is_junk_rubric(t: str) -> bool:
    t = t.strip()
    return (
        t.startswith("*")
        or t.startswith("( [")
        or t.startswith("←")
        or "St-Takla" in t
        or re.fullmatch(r"\(?\s*مز[\s\d:–\-]+\)?\.?", t) is not None
        or len(t) < 3
    )


class Builder:
    def __init__(self, draft):
        self.d = draft
        self.n = 0

    def bid(self):
        self.n += 1
        return f"b{self.n:04d}"

    def blocks(self, page, idx=None, drop=(), roles=None, when=None, swap=(), notes=None):
        roles = roles or {}
        when = when or {}
        src = self.d[page]["blocks"]
        out = []
        prev_rubric = ""
        rng = idx if idx is not None else range(len(src))
        for i in rng:
            if i in drop:
                continue
            b = src[i]
            if b["kind"] == "rubric":
                if is_junk_rubric(b["ar"]):
                    continue
                t = clean(b["ar"])
                blk = {"id": self.bid(), "type": "rubric", "ar": t}
                # a bracketed prayer text right after an instruction that says it is said silently
                if (t.startswith("(") or t.startswith('"')) and re.search(r"سر(ًا|ا|اً)|السرية", prev_rubric):
                    blk["inaudible"] = True
                prev_rubric = t
                out.append(blk)
            else:
                ar, mu = b["ar"], b["mu"]
                if i in swap:
                    ar, mu = mu, ar
                role = roles.get(i, b.get("role")) or "priest"
                mu = re.sub(r"\s*يكمل الثلاث اواشى الصغار.*$", "", mu)  # rubric leaked into a source cell
                blk = {"id": self.bid(), "type": "text", "role": role, "ar": clean(ar), "copAr": clean(mu)}
                if b.get("en"):
                    blk["en"] = clean(b["en"])
                out.append(blk)
            if i in when:
                out[-1]["when"] = C[when[i]]
        return out

    def text(self, role, ar, mu, en=None, when=None):
        blk = {"id": self.bid(), "type": "text", "role": role, "ar": ar, "copAr": mu}
        if en:
            blk["en"] = en
        if when:
            blk["when"] = C[when]
        return blk

    def rubric(self, ar, en=None):
        blk = {"id": self.bid(), "type": "rubric", "ar": ar}
        if en:
            blk["en"] = en
        return blk


def item(id_, ar, en, blocks, kind="prayer", when=None, notes=None, optional=False, src=None):
    it = {"id": id_, "title": {"ar": ar, "en": en}, "kind": kind, "blocks": blocks}
    if when:
        it["when"] = C[when]
    if notes:
        it["notes"] = notes
    if optional:
        it["optional"] = True
    if src:
        it["sources"] = src
    return it


def main():
    draft = json.load(open(sys.argv[1], encoding="utf-8"))
    B = Builder(draft)
    url = lambda p: [draft[p]["url"]]
    P, D, L = "priest", "deacon", "people"

    # ---------------------------------------------------------------- creed
    creed_intro = [
        ("نعظمك يا أم النور الحقيقي، ونمجدك أيتها العذراء القديسة والدة الإله، لأنك ولدت لنا مخلص العالم، أتى وخلص نفوسنا.",
         "تين تشيسي أممو أثماف أمبي أوؤيني أنطا أفمي: تين تي أوؤ نيه أو ثي أثؤواب أووه أماسنوتي: جيه أريميسي نان أم أبسوتير أمبي كوزموس تيرف: أفئي أووه أفسوتي أنين بسيشي.",
         "We magnify you, O Mother of the True Light, and we glorify you, O Holy Virgin, Mother of God, for you have borne for us the Saviour of the world; He came and saved our souls."),
        ("المجد لك يا سيدنا وملكنا المسيح، فخر الرسل، إكليل الشهداء، تهليل الصديقين، ثبات الكنائس، غفران الخطايا.",
         "أوؤو ناك بين نيب بين أورو بي إخريستوس: أبشوشو أنني أبوستولوس: بي أكلوم أنتيه ني مارتيروس: أبثيليل أنني ذيكيؤس: أبطاجرو أنني أكليسيا: أبكو إيفول أنتيه ني نوفي.",
         "Glory to You, our Master and King, Christ: the pride of the Apostles, the crown of the martyrs, the joy of the righteous, the firmness of the churches, the forgiveness of sins."),
        ("نبشر بالثالوث القدوس، لاهوت واحد، نسجد له ونمجده. يا رب ارحم. يا رب ارحم. يا رب بارك. آمين.",
         "تين هي أويش أن تي أترياس أثؤواب: أس خين أوميثنوتي أن أو أوت: تين أو أشت أمموس: تين تي أوؤو ناس: كيريه أليسون: كيريه أليسون: كيريه أفلوجيسون. أمين.",
         "We proclaim the Holy Trinity in one Godhead; we worship Him and glorify Him. Lord have mercy. Lord have mercy. Lord bless. Amen."),
    ]
    creed_body = [
        ("نؤمن بإله واحد، الله الآب، ضابط الكل، خالق السماء والأرض، ما يرى وما لا يرى.",
         "تين ناهتي إي أو نوتي إن أؤوت: إفنوتي إفيوت: بي باندوكراطور: في إيتاف ثاميو إن إتفيه نيم إبكاهي: ني إيت أوناف إيرؤو نيم ني إيتيه إن سيناف إيرؤو آن.",
         "We believe in one God, God the Father, the Pantocrator, Creator of heaven and earth, of all things seen and unseen."),
        ("نؤمن برب واحد يسوع المسيح، ابن الله الوحيد، المولود من الآب قبل كل الدهور، نور من نور، إله حق من إله حق،",
         "تين ناهتي إي أو تشويس إن أؤوت: إيسوس بيخريستوس: إبشيري إم إفنوتي بي مونوجينيس: بي ميسي إيفول خين إفيوت خاجؤو إنني إيؤن تيرو: أؤويني إيفول خين أؤويني: أونوتي إنطا إفمي إيفول خين أونوتي إنطا إفمي.",
         "We believe in one Lord Jesus Christ, the only-begotten Son of God, begotten of the Father before all ages; Light of Light, true God of true God;"),
        ("مولود غير مخلوق، مساو للآب في الجوهر، الذي به كان كل شيء. هذا الذي من أجلنا نحن البشر، ومن أجل خلاصنا، نزل من السماء، وتجسد من الروح القدس ومن مريم العذراء، وتأنس.",
         "أوميسي بيه أوثاميو آن بيه: أوموؤسيوس بيه نيم إفيوت: في إيطا هوب نيفين شوبي إيفول هيتوتف: فاي إيتيه إثفيتين آنون خاني رومي نيم إثفيه بين أوجاي: آفئي إيبيسيت إيفول خين إتفيه: آفتشي ساركس إيفول خين بي إبنيفما إثؤواب نيم إيفول خين ماريا تي بارثينوس: أووه آف إررومي.",
         "begotten, not created; of one essence with the Father, by whom all things were made; who for us men and for our salvation came down from heaven, and was incarnate of the Holy Spirit and of the Virgin Mary, and became man."),
        ("وصلب عنا على عهد بيلاطس البنطي، وتألم وقبر، وقام من بين الأموات في اليوم الثالث كما في الكتب، وصعد إلى السموات، وجلس عن يمين أبيه، وأيضًا يأتي في مجده ليدين الأحياء والأموات، الذي ليس لملكه انقضاء.",
         "أووه آف إر إستافرونين إمموف إي إهري إيجون ناهرين بونتيوس بيلاتوس: آفشيب إمكاه: أووه آفكوسف: أووه أفتونف إيفول خين ني إثمؤوت خين بي إيهؤو إمماه شومت كاطا ني إغرافي: أفشيناف إي إبشوي إي نيفيؤي: آف هيمسي ساؤوي نام إمبيف يوت: كيه بالين إفنيو خين بيف اؤو إي تيهاب إي ني أونخ نيم ني إثموؤت: في إيتيه تيف ميت أورو أو آثمونك تيه.",
         "And He was crucified for us under Pontius Pilate, suffered and was buried. On the third day He rose from the dead according to the Scriptures, ascended into heaven, and sits at the right hand of His Father; He is coming again in His glory to judge the living and the dead, whose kingdom shall have no end."),
        ("نعم نؤمن بالروح القدس، الرب المحيي المنبثق من الآب، نسجد له ونمجده مع الآب والابن، الناطق في الأنبياء.",
         "سيه تين ناهتي إي بي إبنيفما إثؤواب: إبتشويس إن ريفتي إم إب أونخ في إثنيو إيفول خين إفيوت: سيه أؤوشت إمموف سيه تي اؤو ناف: نيم إفيوت نيم إبشيري: في إيتاف صاجي خين ني إبروفيتيس.",
         "Yes, we believe in the Holy Spirit, the Lord, the Giver of Life, who proceeds from the Father; who with the Father and the Son is worshipped and glorified; who spoke by the prophets."),
        ("وبكنيسة واحدة مقدسة جامعة رسولية. ونعترف بمعمودية واحدة لمغفرة الخطايا. وننتظر قيامة الأموات وحياة الدهر الآتي. آمين.",
         "إي اؤي إن آجيا إن كاثوليكي إن آبوسطوليكي إنيك إكليسيا: تين إرمولوجين إن او اومس إن اؤوت إي إبكو إيفول إنتيه ني نوفي: تين جوشت إيفول خا إتهي إنتي أناسطاسيس إنتي نيريف موؤوت نيم بي أونخ إنتي بي أوؤون إثنيو: آمين.",
         "And in one holy, catholic and apostolic church. We confess one baptism for the remission of sins. We look for the resurrection of the dead and the life of the age to come. Amen."),
    ]

    # ---------------------------------------------------------- Lord's prayer
    lords_prayer = B.text(
        L,
        "أبانا الذي في السموات، ليتقدس اسمك، ليأت ملكوتك، لتكن مشيئتك، كما في السماء كذلك على الأرض. خبزنا الذي للغد أعطنا اليوم، واغفر لنا ذنوبنا كما نغفر نحن أيضًا للمذنبين إلينا، ولا تدخلنا في تجربة، لكن نجنا من الشرير. بالمسيح يسوع ربنا، لأن لك الملك والقوة والمجد إلى الأبد. آمين.",
        "جي بينيوت إتخين نيفيؤوي: ماريف طوفو إنجي بيكران: ماريسئي إنجي تيك ميت أوورو: بيتي هناك ماريف شوبي: إم إفريتي خين إتفي نيم هيجين بيكاهي: بين أويك إنتي راستي مييف نان إمفوأوو: أووه كا ني إت إيرون نان إيفول: إم إفريتي هون إنتين كو إيفول إن ني إتي أو أون إنتان إيروؤو: أووه إمبير إنتين إيخون إي بيرازموس: اللا ناهمين إيفول ها بي بيتهوؤو: خين بي إخريستوس إيسوس بين تشويس: جي ثوك تي تي ميت أوورو نيم تي جوم نيم بي أوأوو شا إينيه: آمين.",
        "Our Father who art in heaven, hallowed be Thy name. Thy kingdom come. Thy will be done on earth as it is in heaven. Give us this day our daily bread, and forgive us our trespasses as we forgive those who trespass against us. And lead us not into temptation, but deliver us from the evil one, in Christ Jesus our Lord, for Thine is the kingdom, the power and the glory forever. Amen.",
    )

    # -------------------------------------------------------------- hitenies
    hitenies_rows = [
        ("للعذراء", "St. Mary", "بشفاعات والدة الإله القديسة مريم، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إبريسفيا إنتي تي ثيؤطوكوس إثؤواب ماريا إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("للملائكة", "The Archangels", "بشفاعات السبعة رؤساء الملائكة والطغمات السمائية، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إبريسفيا إنتي بي شاشف إن أرشي آنجيلوس نيم ني طغما إن إيبورانيون إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("للرسل", "The Apostles", "بصلوات سادتي الآباء الرسل والسبعين تلميذًا، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إفكي إنتي ناشويس إنيوتي إن آبوسطولوس نيم إبسيبي إنتي ني ماثيتيس إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("للقديس إستفانوس", "St. Stephen", "بصلوات رئيس الشمامسة المبارك إستفانوس أول الشهداء، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إفكي إنتي بي آرشي ذياكون إتزماروؤت إستيفانوس بي شورب إممارتيروس إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("لمارمرقس", "St. Mark", "بصلوات ناظر الإله الإنجيلي مرقس الرسول، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إفكي إنتي بي ثيئوريموس إن إف آنجيليستيس ماركوس بي آبوسطولوس إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("لمارجرجس", "St. George", "بصلوات لابس الجهاد الشهيد سيدي الملك جاورجيوس، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إفكي إنتي بي آثلوفوروس إم مارتيروس باشويس إبؤرو جيئورجيوس إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("لمارمينا", "St. Mina", "بصلوات لابس الجهاد الشهيد أبا مينا العجائبي، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إفكي إنتي بي آثلوفوروس إم مارتيروس أفا مينا إنتي ني فايات إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("لقديسي اليوم", "Saints of the day", "بصلوات قديسي هذا اليوم كل واحد باسمه، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين ني إفكي إنتي ني إثؤواب إنتي باي إيهوؤو بي أوواي بي أوواي كاطا بيفران إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
        ("للأب البطريرك", "The Pope", "احفظ لنا حياة أبينا المكرم رئيس الكهنة البابا أنبا (...)، يا رب أنعم لنا بمغفرة خطايانا.",
         "هيتين نو إفكي آريه إبؤنخ إمبين يوت إتطايوت إن أرشي إيريفس بابا آفا (...) إبشويس آري إهموت نان إمبي كو إيفول إنتي نين نوفي."),
    ]
    hitenies = []
    for ar_t, en_t, ar, mu in hitenies_rows:
        hitenies.append(B.rubric(ar_t, en_t))
        hitenies.append(B.text(L, ar, mu))
    hitenies.append(B.rubric("وإن كان أحد الأساقفة حاضرًا:", "If a bishop is present:"))
    hitenies.append(B.text(L, "احفظ لنا حياة أبينا المكرم الأسقف أنبا (...)، يا رب أنعم لنا بمغفرة خطايانا.",
                           "هيتين نو إفكي آريه إبؤنخ إم بنيوت إتطايوت إن ذيكيئوس آفا (...) بي إبسكوبوس إبشويس آري إهموت نان.", when="bishop"))
    hitenies += B.blocks("b12", [20, 21], roles={21: L})

    # ----------------------------------------------------------- psalm 150
    ps150 = B.blocks("x09", range(17, 32), swap=set(range(17, 32)), roles={i: L for i in range(17, 32)})
    ps150 += B.blocks("b68", [1, 2, 3, 4], roles={2: L, 4: L}, when={2: "sunday", 4: "notSunday"})

    sections = []

    # ======================================================= 1. Offertory
    sections.append({"id": "offertory", "title": {"ar": "تقديم الحمل", "en": "The Offertory"}, "items": [
        item("blessing-hymn", "لحن البركة: نسجد لآب النور", "Hymn of the Blessing", B.blocks("x01", [0, 2], roles={2: L}),
             kind="hymn", optional=True, src=url("x01"),
             notes=[{"en": "Sung at the end of Morning Raising of Incense, before the Liturgy.", "ar": "يقال بعد رفع بخور باكر، قبل بدء القداس."}]),
        item("choosing-lamb", "اختيار الحمل", "Choosing the Lamb", B.blocks("b02"), src=url("b02")),
        item("lamb-procession", "دورة الحمل", "Procession of the Lamb", B.blocks("b03", [0, 1], roles={1: D}), src=url("b03")),
        item("alleluia-fai-pe", "الليلويا فاي بي بي إيهوؤو (هذا هو اليوم)", "Alleluia, This is the day", B.blocks("x03", [2], roles={2: L}),
             kind="hymn", when="nonFast", src=url("x03")),
        item("alleluia-je-efmevi", "الليلويا جي إفميفئي (إن فكر الإنسان)", "Alleluia, The thought of man", B.blocks("x04", [1], roles={1: L}),
             kind="hymn", when="fastWeekdayNotLent", src=url("x04")),
        item("alleluia-lent", "لحن تقديم الحمل الصيامي", "Lenten Offertory hymn", [B.rubric("في أيام الصوم الكبير (عدا السبوت والآحاد) يقال لحن صيامي خاص. لم يُضف نصه بعد.", "On Great Lent weekdays a special Lenten hymn is sung. Its text has not been added yet.")],
             kind="hymn", when="lentWeekday"),
        item("signing-lamb", "رشومات الحمل", "Signing of the Lamb", B.blocks("b04", roles={3: P, 5: P, 7: P}), src=url("b04")),
        item("deacon-response-offertory", "مرد الشماس: واحد هو الآب القدوس", "Deacon's response: One is the Holy Father",
             B.blocks("b05", range(0, 6), roles={3: D, 5: L}), kind="response", src=url("b05")),
        item("thanksgiving", "صلاة الشكر", "Prayer of Thanksgiving",
             B.blocks("b06", roles={0: P, 16: P, 18: P, 20: P, 22: P, 24: P, 25: P}, when={20: "notMonastery", 22: "monastery"}), src=url("b06")),
        item("sotis-amen", "خلصت حقًا: سوتيس آمين", "Sotis Amen", B.blocks("b07", [0, 1], roles={1: L}), kind="response", src=url("b07")),
        item("ni-saviv", "يا كل حكماء إسرائيل: ني سافيف تيرو", "All you wise of Israel", B.blocks("b07", [3], roles={3: L}),
             kind="hymn", when="bishop", src=url("b07")),
        item("offertory-prayer", "صلاة التقدمة (سرًا)", "Prayer of the Offertory (inaudible)", B.blocks("b08"), src=url("b08")),
        item("absolution-servants", "تحليل الخدام", "Absolution of the Servants", B.blocks("b09", roles={0: P}), src=url("b09")),
    ]})

    # ================================================== 2. Liturgy of the Word
    sections.append({"id": "word", "title": {"ar": "قداس الكلمة", "en": "Liturgy of the Word"}, "items": [
        item("pauline-incense", "سر بخور البولس", "Incense of the Pauline", B.blocks("b10", [0, 4, 5], roles={5: P}), src=url("b10")),
        item("tai-shori", "هذه المجمرة: طاي شوري", "Tai Shori (This golden censer)", B.blocks("b11", [11], roles={11: L}),
             kind="hymn", when="taiShori", src=url("b11"),
             notes=[{"en": "Practice varies slightly between churches; follow your church's cantor.", "ar": "قد تختلف الممارسة قليلًا بين الكنائس، اتبع المعلم في كنيستك."}]),
        item("ti-shori", "المجمرة الذهب هي العذراء: تي شوري", "Ti Shori (The golden censer is the Virgin)", B.blocks("x05", [2], roles={2: L}),
             kind="hymn", when="tiShori", src=url("x05")),
        item("ti-shori-lent", "إنثو تي تي شوري (الصوم الكبير)", "Entho te ti shori (Great Lent)", [B.rubric("في أيام الصوم الكبير (عدا السبوت والآحاد) يقال لحن «أنت هي المجمرة» بدلًا من السابق. لم يُضف نصه بعد.", "On Great Lent weekdays 'Entho te ti shori' is sung instead. Its text has not been added yet.")],
             kind="hymn", when="lentWeekday"),
        item("hitenies", "الهيتنيات (أرباع الشفاعات)", "Hitenies (Intercessions of the saints)", hitenies, kind="hymn", src=url("b12"),
             notes=[{"en": "Coptic text from the Kholagy; the Arabic of each verse is a standard rendering added by the editor.", "ar": "النص القبطي من الخولاجي، والترجمة العربية لكل ربع أضيفت للتسهيل."}]),
        item("pauline", "البولس", "The Pauline Epistle", B.blocks("b13", [1, 2, 3, 4, 5, 7], roles={3: D, 5: D}), kind="reading", src=url("b13")),
        item("pauline-bishop", "نعمة ربنا يسوع: بي إهموت غار", "Pi-ehmot gar (with a bishop)", B.blocks("x06", [0], roles={0: L}),
             kind="response", when="bishop", src=url("x06")),
        item("catholicon", "الكاثوليكون", "The Catholic Epistle",
             B.blocks("b14", range(0, 11), roles={1: L, 3: L, 5: L}, when={3: "bishop", 5: "bishop"}), kind="reading", src=url("b14"),
             notes=[{"en": "The response shown is the annual one; feasts and seasons have their own.", "ar": "المرد المذكور هو المرد السنوي، وللأعياد والمواسم مردات خاصة."}]),
        item("praxis", "الإبركسيس", "The Acts (Praxis)", B.blocks("b16", range(0, 16), roles={5: L, 7: L}), kind="reading", src=url("b16"),
             notes=[{"en": "The Praxis response shown (Shere ne Maria) is the annual one; feasts and seasons have their own.", "ar": "مرد الإبركسيس المذكور هو المرد السنوي، وللأعياد والمواسم مردات خاصة."}]),
        item("synaxarium-trisagion", "السنكسار والثلاث تقديسات (آجيوس)", "Synaxarium & Trisagion (Agios)",
             B.blocks("b18", roles={4: L, 5: L, 6: L, 7: L}), kind="hymn", src=url("b18"),
             notes=[{"en": "During the Holy Fifty Days (Pascha), all three verses end with \"who rose from the dead and ascended into heaven\".", "ar": "في الخماسين المقدسة تقال الثلاث مرات: «يا من قام من الأموات وصعد إلى السموات»."}]),
        item("bishop-psalm", "ما يقال في حضور أحد الآباء: مارو إتشاسف", "Psalm response with a bishop present",
             B.blocks("b19", range(0, 7), roles={2: L, 4: L, 6: L}), kind="hymn", when="bishop", src=url("b19")),
        item("gospel-litany", "أوشية الإنجيل", "Litany of the Gospel", B.blocks("b20", [1, 2, 3, 4]), src=url("b20")),
        item("gospel", "الإنجيل", "The Gospel", B.blocks("g01", [4, 5, 6, 7, 8, 9], roles={5: D, 6: D, 8: D, 9: L}), kind="reading", src=url("g01")),
        item("gospel-response", "مرد الإنجيل: أونياتو", "Gospel response: Ouniatou", B.blocks("b21", [0, 2], roles={2: L}), kind="response", src=url("b21"),
             notes=[{"en": "This is the annual response; feasts, Kiahk, Lent and Pascha have their own.", "ar": "هذا هو المرد السنوي، وللأعياد وكيهك والصوم والخماسين مردات خاصة."}]),
    ]})

    # ===================================================== 3. Litanies & creed
    sections.append({"id": "faithful", "title": {"ar": "الأواشي الكبار وقانون الإيمان", "en": "Litanies & the Creed"}, "items": [
        item("litany-peace", "أوشية السلام", "Litany of Peace", B.blocks("b22", roles={5: P, 9: P}), kind="litany", src=url("b22")),
        item("litany-fathers", "أوشية الآباء", "Litany of the Fathers", B.blocks("b23", roles={1: P, 3: P, 8: P}, when={3: "bishop"}), kind="litany", src=url("b23")),
        item("litany-assemblies", "أوشية الاجتماعات", "Litany of the Assemblies", B.blocks("b24", range(0, 20), roles={3: P, 9: P, 16: P, 18: D}), kind="litany", src=url("b24")),
        item("creed", "قانون الإيمان", "The Orthodox Creed",
             [B.text(L, a, m, e) for a, m, e in creed_intro] + [B.text(L, a, m, e) for a, m, e in creed_body],
             kind="hymn", src=["https://stgeorgesaman.com/libraries/hymns-library/praise/midnight-praise/conclusion/the-orthodox-creed/",
                               "https://madraset-elshamamsa.com/articles/Coptic/QanonIman.php"],
             notes=[{"en": "The congregation says the Creed; the last phrase is chanted aloud.", "ar": "يقول الشعب قانون الإيمان، ويقولون الجملة الأخيرة بصوت عال."}]),
    ]})

    # ====================================================== 4. Reconciliation
    sections.append({"id": "reconciliation", "title": {"ar": "صلاة الصلح", "en": "The Reconciliation"}, "items": [
        item("reconciliation", "صلاة الصلح", "Prayer of Reconciliation", B.blocks("b25", range(0, 10), roles={6: D}), src=url("b25")),
        item("aspasmos-adam", "الإسبسمس الآدام: أونوف إممو ماريا", "Aspasmos Adam: Rejoice O Mary", B.blocks("b26", [0], roles={0: L}),
             kind="hymn", when="adam", optional=True, src=url("b26")),
        item("aspasasthe", "قبلوا بعضكم بعضًا: أسبازيستي", "Greet one another (Aspasasthe)", B.blocks("b27", [0, 1, 2, 3], roles={0: D, 1: D, 3: D}),
             kind="response", src=url("b27")),
        item("hiten-ni-presvia", "بشفاعات والدة الإله: هيتين ني إبريسفيا", "Through the intercessions", B.blocks("b28", [0], roles={0: L}),
             kind="hymn", src=url("b28")),
    ]})

    # ============================================================ 5. Anaphora
    sections.append({"id": "anaphora", "title": {"ar": "الأنافورا (رفع القرابين)", "en": "The Anaphora"}, "items": [
        item("axion", "مستحق وعادل: أكسيون", "It is meet and right (Axion)", B.blocks("b30", roles={9: P}), kind="response", src=url("b30")),
        item("aspasmos-watos", "الإسبسمس الواطس: إبشويس إفنوتي", "Aspasmos Watos: O Lord God of hosts",
             B.blocks("b32", [1, 5, 6, 7, 8, 9], roles={1: L, 7: L, 9: L}, when={7: "airs", 9: "waters"}),
             kind="hymn", when="watos", optional=True, src=url("b32"),
             notes=[{"en": "The ending 'bless the seeds' changes with the agricultural season (seeds / airs / waters).", "ar": "تتغير الجملة الخاصة بالزروع حسب الموسم (الزروع / الأهوية / المياه)."}]),
        item("ni-cherubim", "الشاروبيم يسجدون لك: ني شيروبيم", "The Cherubim worship You", B.blocks("b31", [1], roles={1: L}), kind="hymn", src=url("b31")),
        item("agios-anaphora", "قدوس قدوس: إكؤواب", "Holy, holy (Ekouab)", B.blocks("b33", roles={4: L}), src=url("b33")),
        item("incarnation", "تجسد وتأنس: آفتشي ساركس", "He was incarnate", B.blocks("b34"), src=url("b34")),
        item("resurrection", "وقام من بين الأموات", "He rose from the dead", B.blocks("b35"), src=url("b35")),
        item("institution", "ووضع لنا هذا السر", "The Institution", B.blocks("b36", roles={6: P}), src=url("b36")),
        item("signing-bread", "رشومات الخبز", "Signing of the Bread", B.blocks("b37"), src=url("b37")),
        item("signing-cup", "رشومات الكأس", "Signing of the Cup", B.blocks("b38"), src=url("b38")),
        item("amen-ton-thanaton", "تبشرون بموتي: آمين طون ثاناطون", "Your death, O Lord, we proclaim", B.blocks("b39"), kind="response", src=url("b39")),
        item("epiclesis", "حلول الروح القدس", "The Invocation of the Holy Spirit", B.blocks("b40"), src=url("b40")),
        item("make-us-worthy", "اجعلنا مستحقين", "Make us all worthy", B.blocks("b41"), src=url("b41")),
    ]})

    # ======================================================= 6. Intercessions
    sections.append({"id": "intercessions", "title": {"ar": "الأواشي الصغار", "en": "The Intercessions"}, "items": [
        item("int-peace", "أوشية السلام", "For peace", B.blocks("b42"), kind="litany", src=url("b42")),
        item("int-fathers", "أوشية الآباء", "For the fathers", B.blocks("b43", roles={4: P}), kind="litany", src=url("b43")),
        item("int-place", "أوشية الموضع", "For this holy place", B.blocks("b44"), kind="litany", src=url("b44")),
        item("int-mercy", "أوشية الرحمة", "Remember, O Lord", B.blocks("b45"), kind="litany", src=url("b45")),
        item("int-waters", "أوشية المياه", "For the waters", B.blocks("b46", [1, 2, 3], roles={1: P}), kind="litany", when="waters", src=url("b46")),
        item("int-seeds", "أوشية الزروع", "For the seeds", B.blocks("b47", [1, 2, 3], roles={1: P}), kind="litany", when="seeds", src=url("b47")),
        item("int-airs", "أوشية الأهوية والثمار", "For the airs & fruits", B.blocks("b48", [1, 2, 3]), kind="litany", when="airs", src=url("b48")),
        item("int-raise", "أصعدها كمقدارها", "Raise them to their measure", B.blocks("b48", [4, 5, 6]), kind="litany", src=url("b48")),
        item("int-oblations", "أوشية القرابين", "For the oblations", B.blocks("b49"), kind="litany", src=url("b49")),
    ]})

    # ====================================================== 7. Commemoration
    sections.append({"id": "commemoration", "title": {"ar": "المجمع والترحيم", "en": "Commemoration of the Saints"}, "items": [
        item("commemoration", "مجمع القديسين", "Commemoration of the Saints", B.blocks("b50"), src=url("b50")),
        item("diptych", "القارئون فليقولوا (الترحيم)", "The Diptych", B.blocks("b51"), src=url("b51")),
        item("pi-nishti", "العظيم أنبا أنطونيوس: بي نيشتي", "Pi nishti (The great Abba Antony)", B.blocks("b52"), kind="hymn", src=url("b52")),
        item("erepou-esmou", "بركتهم المقدسة: إريبو إزمو", "May their holy blessing", B.blocks("b53", [0, 1]), kind="response", src=url("b53")),
        item("hos-een", "أولئك يا رب / كما كان", "Those, O Lord / As it was", B.blocks("b54"), kind="response", src=url("b54")),
        item("lead-us", "وإهدنا إلى ملكوتك", "Guide us into Your kingdom", B.blocks("b55"), src=url("b55")),
    ]})

    # ================================================ 8. Fraction & Communion
    sections.append({"id": "communion", "title": {"ar": "القسمة والتناول", "en": "Fraction & Communion"}, "items": [
        item("thanksgiving-again", "وأيضًا فلنشكر", "Again let us give thanks", B.blocks("b56"), src=url("b56")),
        item("holy-body", "الجسد المقدس والدم الكريم", "The Holy Body and Precious Blood", B.blocks("b57"), kind="response", src=url("b57")),
        item("fraction", "صلاة القسمة", "The Fraction", B.blocks("b58") + B.blocks("b59"), src=url("b58") + url("b59"),
             notes=[{"en": "The fraction prayer changes with the occasion; the people answer \"Kyrie eleison\" (Lord have mercy) after each phrase.", "ar": "تتغير صلاة القسمة حسب المناسبة، ويرد الشعب «كيريي إليسون» في ختام كل فقرة."}]),
        item("lords-prayer", "أبانا الذي في السموات", "The Lord's Prayer", [lords_prayer] + B.blocks("b60", range(1, 18)), kind="hymn",
             src=url("b60") + ["https://madraset-elshamamsa.com/articles/Coptic/GeBeniot.php"]),
        item("awashy", "الأواشي (سرًا)", "Inaudible litanies", B.blocks("b61"), src=url("b61")),
        item("ta-agia", "القدسات للقديسين: طا آجيا تيس آجيس", "The holies for the holy", B.blocks("b62"), kind="response", src=url("b62")),
        item("soma-agion", "جسد مقدس: سوما آجيون", "Holy Body (Soma agion)", B.blocks("b63", roles={7: P, 9: P}), kind="response", src=url("b63")),
        item("confession", "الاعتراف", "The Confession", B.blocks("b64"), src=url("b64")),
        item("deacon-confession", "اعتراف الشماس", "The Deacon's Confession", B.blocks("b65"), kind="response", src=url("b65")),
        item("distribution", "التوزيع", "Distribution of the Mysteries", B.blocks("b66") + B.blocks("b67"), src=url("b66")),
        item("psalm-150", "المزمور المائة والخمسون: إزمو إفنوتي", "Psalm 150", ps150, kind="hymn", src=url("x09") + url("b68"),
             notes=[{"en": "Seasonal Psalm 150 tunes and endings (Kiahk, Lent, Pascha, feasts) are not yet included.", "ar": "الألحان والختام الخاصة بالمواسم (كيهك، الصوم، الخماسين، الأعياد) لم تُضف بعد."}]),
        item("bi-oik", "خبز الحياة: بي أويك", "Bread of Life (Pi-oik)", B.blocks("b69", range(0, 11), roles={i: L for i in range(0, 10)}),
             kind="hymn", optional=True, src=url("b69"),
             notes=[{"en": "Sung during communion on annual days if distribution continues.", "ar": "تقال أثناء التوزيع في الأيام السنوية إذا لم ينته التوزيع."}]),
        item("after-communion", "صلاة الشكر بعد التناول", "Thanksgiving after Communion", B.blocks("b70"), src=url("b70")),
        item("dismissal", "ملاك الذبيحة والانصراف", "Angel of the sacrifice & Dismissal", B.blocks("b71"), src=url("b71")),
    ]})

    # drop empty items
    for s in sections:
        s["items"] = [i for i in s["items"] if i["blocks"]]

    liturgy = {
        "$schema": "../schema/liturgy.schema.json",
        "id": "st-basil",
        "version": 1,
        "title": {"ar": "القداس الباسيلي", "en": "The Liturgy of St. Basil"},
        "sources": {
            "primary": "St-Takla.org — Kholagy (Coptic Orthodox Euchologion), Liturgy of St. Basil",
            "url": "https://st-takla.org/Lyrics-Spiritual-Songs/Words-of-Coptic-Alhan-Tasbeha-Kodas/Arabic-Coptic-Liturgy-Lyrics/Arab-Copts-Mass-Book-002-index-El-Kodas-El-Basily.html",
        },
        "sections": sections,
    }
    json.dump(liturgy, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    n_items = sum(len(s["items"]) for s in sections)
    n_blocks = sum(len(i["blocks"]) for s in sections for i in s["items"])
    print(f"sections={len(sections)} items={n_items} blocks={n_blocks}")


if __name__ == "__main__":
    main()
