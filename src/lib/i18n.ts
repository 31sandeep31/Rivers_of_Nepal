/** English / Nepali strings for the interface, classes, basins and the generated narrative. */
export type Lang = "en" | "ne";

const DEV = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];
/** digits in the chosen script (Nepali uses Devanagari numerals) */
export const digits = (s: string, lang: Lang) => (lang === "ne" ? s.replace(/\d/g, d => DEV[+d]) : s);

// [English, Nepali]. {name} placeholders are filled by t().
const D: Record<string, [string, string]> = {
  // header / panel chrome
  "brand.sub": ["origin → exit", "उद्गम → निकास"],
  "search.ph": ["Search river, khola, nadi, municipality…", "नदी, खोला, पालिका खोज्नुहोस्…"],
  "f.basin": ["All basins", "सबै जलाधार"], "f.class": ["All size classes", "सबै आकार वर्ग"], "f.prov": ["All provinces", "सबै प्रदेश"],
  "f.dist": ["All districts", "सबै जिल्ला"], "f.zone": ["Any origin zone", "जुनसुकै उद्गम क्षेत्र"],
  "sort.len": ["Longest first", "लामो पहिला"], "sort.name": ["A → Z", "नामको क्रम"], "sort.order": ["Highest order", "उच्च श्रेणी पहिला"],
  "showall": ["show all streams at every zoom level", "हरेक जुम तहमा सबै खोल्सा देखाउनुहोस्"],
  "unnamed.incl": ["include unnamed streams", "नाम नभएका खोल्सा पनि"], "reset": ["reset", "रिसेट"],
  "n.rivers": ["{n} rivers", "{n} नदी"], "n.river": ["{n} river", "{n} नदी"], "more": ["show more", "थप हेर्नुहोस्"],
  "drop": ["💧 Drop water", "💧 पानी खसाल्नुहोस्"], "drop.tip": ["Click, then click anywhere on the map: see how rain on that spot reaches a river and leaves Nepal", "यसमा थिचेर नक्सामा जहाँसुकै थिच्नुहोस्: त्यहाँ परेको पानी कसरी नदीमा पुगेर नेपाल बाहिर जान्छ हेर्नुहोस्"],
  "borders": ["Borders", "सीमा"], "b.prov": ["Province", "प्रदेश"], "b.dist": ["District", "जिल्ला"], "b.loc": ["Palika", "पालिका"],
  "colour": ["Colour", "रङ"], "c.basin": ["by basin", "जलाधार अनुसार"], "c.river": ["each river different", "प्रत्येक नदी फरक"], "c.class": ["by size class", "आकार अनुसार"],
  "names": ["Names", "नाम"], "lang.tip": ["Switch language", "भाषा परिवर्तन"],
  "loading": ["Loading rivers…", "नदीहरू लोड हुँदैछन्…"],
  // detail
  "back": ["← all rivers", "← सबै नदी"],
  "also": ["also", "अर्को नाम"], "name.geonames": ["name: GeoNames (approx.)", "नाम: GeoNames (अनुमानित)"],
  "name.geonames.tip": ["Name taken from the GeoNames gazetteer and matched to this stream by location, verify locally", "GeoNames बाट लिइएको नाम, स्थानका आधारमा मिलाइएको; स्थानीय रूपमा पुष्टि गर्नुहोस्"],
  "order": ["Strahler order {n}", "स्ट्राहलर श्रेणी {n}"], "seasonal": ["seasonal", "मौसमी"],
  "s.main": ["main course", "मुख्य बहाव"], "s.total": ["all mapped channels", "नक्सांकित सबै धारा"], "s.tribs": ["tributaries upstream ({d} direct)", "माथिल्ला सहायक नदी ({d} प्रत्यक्ष)"],
  "s.elsrc": ["origin elevation", "उद्गमको उचाइ"], "s.elmouth": ["mouth elevation", "मुहानको उचाइ"], "s.slope": ["average gradient", "औसत भिरालोपन"],
  "s.far": ["farthest source to mouth", "टाढाको मूलदेखि मुहानसम्म"],
  "btn.kml": ["KML ⬇", "KML ⬇"], "btn.kmltree": ["KML + all tributaries ⬇", "KML + सबै सहायक नदी ⬇"], "btn.gj": ["GeoJSON ⬇", "GeoJSON ⬇"],
  "btn.link": ["Copy link", "लिंक कपी"], "btn.copied": ["Copied ✓", "कपी भयो ✓"], "btn.fit": ["Zoom to full journey", "पूरा यात्रा हेर्नुहोस्"],
  "opt.title": ["Show on map", "नक्सामा देखाउनुहोस्"], "opt.tribs": ["Tributaries", "सहायक नदी"], "opt.all": ["all upstream ({n})", "माथिका सबै ({n})"], "opt.direct": ["direct only ({n})", "प्रत्यक्ष मात्र ({n})"],
  "opt.unnamed": ["unnamed streams", "नाम नभएका खोल्सा"], "opt.down": ["Route onward", "अघिको बाटो"], "opt.others": ["other rivers (faint)", "अन्य नदी (धमिलो)"],
  "h.route": ["Route onward", "अघिको यात्रा"], "h.journey": ["Journey: origin → exit", "यात्रा: उद्गम → निकास"], "h.tribs": ["Tributaries ({n})", "सहायक नदी ({n})"],
  "h.local": ["Local levels touched ({n})", "छुने स्थानीय तह ({n})"], "h.names": ["Local names along the course", "बहावमा पर्ने स्थानीय नाम"],
  "th.km": ["km", "कि.मी."], "th.trib": ["Tributary", "सहायक नदी"], "th.len": ["Length", "लम्बाइ"], "th.in": ["Joins in", "मिसिने ठाउँ"],
  "no.tribs": ["No tributaries are mapped directly onto the main course.", "मुख्य बहावमा सिधै मिसिने कुनै सहायक नदी नक्सांकित छैन।"],
  "short.unnamed": ["+ {n} short unnamed side streams (see table)", "+ {n} साना नाम नभएका सहायक खोल्सा (तालिकामा हेर्नुहोस्)"],
  "leaves": ["leaves Nepal", "नेपाल छोड्छ"],
  "note.data": ["Geometry and names © OpenStreetMap contributors. Flow direction follows the mapped line direction (corrected against the terrain model where clearly drawn uphill). Stream order is computed on the mapped network, so rivers with unmapped headwaters can look lower-order than they are.", "आकार र नाम © OpenStreetMap योगदानकर्ता। बहावको दिशा नक्सांकित रेखाको दिशा हो (स्पष्ट रूपमा उकालो कोरिएकोलाई भू-उचाइ मोडेलबाट सच्याइएको)। श्रेणी नक्सांकित जालोमै गणना गरिएकाले नक्सांकन नभएका मूल भएका नदी वास्तविकभन्दा सानो देखिन सक्छ।"],
  "note.unnamed": ["This stream has no name in OpenStreetMap or GeoNames. If you know it, enter it and add the copied line to data/name_overrides.json; the next build spreads it up- and downstream.", "यो खोल्सोको नाम OpenStreetMap वा GeoNames मा छैन। थाहा भए यहाँ लेखेर कपी भएको लाइन data/name_overrides.json मा थप्नुहोस्; अर्को बिल्डले माथि र तल जोडिएका भागमा फैलाउँछ।"],
  "ph.en": ["English (e.g. Pidhi Khola)", "अंग्रेजीमा (जस्तै Pidhi Khola)"], "ph.ne": ["Nepali", "नेपालीमा"], "btn.copyov": ["Copy override line", "ओभरराइड लाइन कपी"],
  // legend
  "lg.selected": ["selected river", "छानिएको नदी"], "lg.tribs": ["tributaries", "सहायक नदी"], "lg.route": ["route onward", "अघिको बाटो"], "lg.others": ["other rivers (faint)", "अन्य नदी (धमिलो)"],
  "lg.hint.drop": ["Water-drop view. Click 💧 again to try another spot.", "पानी खसालेको दृश्य। अर्को ठाउँ हेर्न 💧 फेरि थिच्नुहोस्।"],
  "lg.hint.sel": ["Only this river and what you chose to show. Click empty map or “all rivers” to return.", "यो नदी र तपाईंले रोजेको मात्र देखिन्छ। फर्कन खाली नक्सा वा “सबै नदी” थिच्नुहोस्।"],
  "lg.hint.filter": ["Showing all matching streams. Click a legend entry to filter.", "मिल्ने सबै खोल्सा देखाइँदैछ। छान्न सङ्केतको नाम थिच्नुहोस्।"],
  "lg.hint.zoom": ["Zoom {z}: {tier}. Zoom in for smaller streams; click a legend entry to filter.", "जुम {z}: {tier}। साना खोल्सा हेर्न जुम गर्नुहोस्; छान्न सङ्केतको नाम थिच्नुहोस्।"],
  "tier.0": ["every stream", "सबै खोल्सा"], "tier.1": ["all named streams", "नाम भएका सबै खोल्सा"], "tier.2": ["minor rivers and up", "सानो नदी र माथि"],
  "tier.3": ["medium rivers and up", "मध्यम नदी र माथि"], "tier.4": ["major rivers and up", "ठूला नदी र माथि"], "tier.5": ["principal rivers only", "प्रमुख नदी मात्र"],
  "other.basins": ["Other basins", "अन्य जलाधार"], "each.colour": ["Each river has its own colour", "प्रत्येक नदीको आफ्नै रङ"],
  // bulk
  "bulk.kml": ["KML ⬇", "KML ⬇"], "bulk.gj": ["GeoJSON ⬇", "GeoJSON ⬇"], "bulk.csv": ["CSV ⬇", "CSV ⬇"],
  // drop
  "toast.click": ["Click anywhere on the map to drop water there", "पानी खसाल्न नक्सामा जहाँसुकै थिच्नुहोस्"], "toast.follow": ["Following the water downhill…", "पानीलाई ओरालो पछ्याइँदैछ…"],
  "toast.again": ["Click the map to drop water again", "फेरि पानी खसाल्न नक्सामा थिच्नुहोस्"], "toast.server": ["The water simulation needs the atlas server (npm run serve).", "पानीको सिमुलेसनका लागि एटलस सर्भर (npm run serve) चाहिन्छ।"],
  "drop.overland.name": ["Overland, downhill", "जमिनमा, ओरालो"], "drop.title": ["💧 Where does this water go?", "💧 यो पानी कहाँ जान्छ?"], "drop.overland": ["overland to first stream", "पहिलो खोल्सासम्म जमिनमा"], "drop.total": ["total journey", "कुल यात्रा"],
  "drop.rivers": ["rivers followed", "पछ्याइएका नदी"], "drop.river": ["river followed", "पछ्याइएको नदी"], "drop.el": ["drop elevation", "पानी खसेको उचाइ"], "drop.elriver": ["elevation at river", "नदीमा पुग्दाको उचाइ"],
  "drop.into": ["leaves Nepal into", "नेपाल छोडेर जाने देश"], "drop.india": ["India", "भारत"], "drop.another": ["Drop another", "अर्को ठाउँ"], "drop.trace": ["Show route", "बाटो देखाउनुहोस्"], "drop.trace.tip": ["Mark the route on the map. Untick and only the droplet moves, leaving nothing behind", "नक्सामा बाटो चिनो लगाउनुहोस्। नलगाउँदा थोपा मात्र बग्छ, पछाडि केही रहँदैन"], "drop.calm": ["Calm mode", "शान्त मोड"], "drop.calm.tip": ["Calm: close zoom and a slower pace, the camera follows the droplet. Unticked: the whole route in view, as before", "शान्त: नजिकको जुम र ढिलो गति, क्यामेरा थोपाको पछि लाग्छ। नलगाउँदा: पहिलेजस्तै पूरा बाटो एकैचोटि देखिन्छ"], "drop.fit": ["Show whole route", "पूरा बाटो हेर्नुहोस्"], "drop.open": ["Open {name}", "{name} खोल्नुहोस्"],
  "drop.route": ["The route", "बाटो"], "drop.steps": ["Step by step", "चरण-चरणमा"], "drop.fail": ["Try another spot, closer to a hillside or valley inside Nepal.", "नेपालभित्रको पहाडी भिर वा उपत्यका नजिकको अर्को ठाउँ प्रयास गर्नुहोस्।"],
  "drop.note": ["The overland path follows the steepest slope of a 30 m terrain model (Terrarium / SRTM) until it comes within 70 m of a mapped stream; real flow can differ on terraces, roads and fields. The river part follows the mapped network.", "जमिनको बाटो ३० मिटरको भू-उचाइ मोडेल (Terrarium / SRTM) को सबैभन्दा भिरालो दिशामा नक्सांकित खोल्साको ७० मिटर नजिक नपुगुन्जेल जान्छ; पाटा, सडक र खेतमा वास्तविक बहाव फरक हुन सक्छ। नदीको भाग नक्सांकित जालो अनुसार हो।"],
  "tip.origin": ["Origin", "उद्गम"], "tip.dropPoint": ["Drop point", "पानी खसेको ठाउँ"], "tip.reaches": ["Reaches {name}", "{name} मा पुग्छ"], "tip.exit": ["Leaves Nepal", "नेपाल छोड्छ"], "tip.end": ["End of mapped course", "नक्सांकित बहावको अन्त्य"],
  "tip.joins": ["{name} joins · km {km}", "{name} मिसिन्छ · कि.मी. {km}"],
  // classes
  "Principal river": ["Principal river", "प्रमुख नदी"], "Major river": ["Major river", "ठूलो नदी"], "Medium river": ["Medium river", "मध्यम नदी"], "Minor river": ["Minor river", "सानो नदी"],
  "Rivulet": ["Rivulet", "खोल्सी"], "Unnamed stream": ["Unnamed stream", "नाम नभएको खोल्सो"],
  // zones
  "Himalayan (snow / glacier fed)": ["Himalayan (snow / glacier fed)", "हिमाली (हिउँ / हिमनदीबाट)"],
  "Mahabharat & Middle Hills (rain / spring fed)": ["Mahabharat & Middle Hills (rain / spring fed)", "महाभारत र मध्य पहाड (वर्षा / मूलबाट)"],
  "Churia / Siwalik (flashy, seasonal)": ["Churia / Siwalik (flashy, seasonal)", "चुरे / सिवालिक (छिटो बग्ने, मौसमी)"], "Terai plain": ["Terai plain", "तराई मैदान"],
  // basins
  "Koshi": ["Koshi", "कोशी"], "Gandaki (Narayani)": ["Gandaki (Narayani)", "गण्डकी (नारायणी)"], "Karnali": ["Karnali", "कर्णाली"], "Mahakali": ["Mahakali", "महाकाली"],
  "Mechi": ["Mechi", "मेची"], "Kankai": ["Kankai", "कंकाई"], "Kamala": ["Kamala", "कमला"], "Bagmati": ["Bagmati", "बागमती"], "West Rapti": ["West Rapti", "पश्चिम राप्ती"], "Babai": ["Babai", "बबई"],
  "Other / unresolved": ["Basin not determined", "जलाधार निर्धारण भएन"],
  // province names (also used for the province border labels)
  "Madhesh": ["Madhesh", "मधेश"], "Gandaki": ["Gandaki", "गण्डकी"], "Lumbini": ["Lumbini", "लुम्बिनी"], "Sudurpashchim": ["Sudurpashchim", "सुदूरपश्चिम"],
  // palika types
  "Gaunpalika": ["Rural Municipality", "गाउँपालिका"], "Nagarpalika": ["Municipality", "नगरपालिका"], "Upamahanagarpalika": ["Sub-Metropolitan City", "उप-महानगरपालिका"], "Mahanagarpalika": ["Metropolitan City", "महानगरपालिका"],
  // narrative
  "n.origin.rises": ["Origin at {ll}{el}{place}", "उद्गम {ll}{el}{place}"], "n.origin.enters": ["Enters Nepal at {ll}{el}{place}", "{ll}{el}{place} मा नेपालमा प्रवेश गर्छ"], "n.origin.formed": ["Begins {place}where {a} meet", "{place}{a} मिलेर सुरु हुन्छ"],
  "n.el": [", {m} m", ", {m} मिटर"], "n.in": [" in {p}", " {p} मा"], "n.at": [" at {p}", " {p} मा"],
  "n.area.first": ["In {p} ({prov} Province), {km} here", "{p} ({prov} प्रदेश), यहाँ {km}"], "n.area.next": ["Enters {p} ({prov} Province), {km} here", "{p} ({prov} प्रदेश) मा पस्छ, यहाँ {km}"],
  "n.boundary": ["Forms the boundary between {a} and {b}, {km}", "{a} र {b} बीचको सिमाना बनाउँछ, {km}"],
  "n.trib": ["{name} joins from {from} ({km} long)", "{name} {from} बाट मिसिन्छ ({km} लामो)"], "n.trib.side": ["the side", "छेउबाट"],
  "n.end.joins": ["Flows into {name} (km {k} of {name})", "{name} मा मिसिन्छ ({name} को कि.मी. {k})"],
  "n.end.becomes": ["Meets {partners}the main course; from here it is called {name}", "{partners}मुख्य बहावसँग मिल्छ; यहाँदेखि यसलाई {name} भनिन्छ"],
  "n.end.border": ["Leaves Nepal across the international border", "अन्तर्राष्ट्रिय सिमाना पार गरी नेपाल छोड्छ"], "n.end.sink": ["Mapped course ends (continuation not mapped)", "नक्सांकित बहाव यहीँ सकिन्छ (अघिको बाटो नक्सांकन नभएको)"],
  "n.route": ["Route onward: {r}", "अघिको बाटो: {r}"], "n.names": ["Local names: {r}", "स्थानीय नाम: {r}"],
  "n.far": ["Farthest source: {ll}{place}, via {via} ({len} from there to the mouth)", "टाढाको मूल: {ll}{place}, {via} हुँदै (त्यहाँदेखि मुहानसम्म {len})"],
  "sum.origin": ["{name} rises at {ll}{el}{place}{zone}.", "{name} {ll}{el}{place}बाट उद्गम हुन्छ{zone}।"],
  "sum.formed": ["{name} begins {place}at the meeting of {a}.", "{name} {place}{a} को संगमबाट सुरु हुन्छ।"],
  "sum.enters": ["{name} enters Nepal at {ll}{el}{place}; its source lies outside the mapped area.", "{name} {ll}{el}{place} मा नेपालमा प्रवेश गर्छ; यसको मूल नक्सांकित क्षेत्र बाहिर छ।"],
  "sum.far": ["Its farthest source is at {ll}{place}, reached via {via}; measured from there the river is {len} long.", "यसको सबैभन्दा टाढाको मूल {ll}{place} छ ({via} हुँदै); त्यहाँदेखि नदी {len} लामो छ।"],
  "sum.names": ["Along its course the channel is also known as {r}.", "बहावको क्रममा यही धारालाई {r} पनि भनिन्छ।"],
  "sum.course": ["It flows {km} through {n} local levels ({list}) across {d} districts ({dl}).", "यो {n} स्थानीय तह ({list}) हुँदै {d} जिल्ला ({dl}) मा {km} बग्छ।"],
  "sum.exit.joins": ["After {km} it flows into {into}{at} (km {k} of {into}).", "{km} पछि यो{at} {into} मा मिसिन्छ ({into} को कि.मी. {k})।"],
  "sum.exit.becomes": ["{at}it meets {partners}and continues as one channel. From this point it is called {name}.", "{at}यो {partners}सँग मिलेर एउटै धारा बन्छ। यहाँदेखि यसलाई {name} भनिन्छ।"],
  "sum.atmouth": ["At its mouth ", "मुहानमा "],
  "sum.exit.border": ["It leaves Nepal across the international border{at}.", "यो{at} अन्तर्राष्ट्रिय सिमाना पार गरी नेपाल छोड्छ।"],
  "sum.exit.sink": ["The mapped course ends{at}; the continuation is not mapped in OpenStreetMap (it may sink into the Terai plain, feed a canal, or be missing).", "नक्सांकित बहाव{at} सकिन्छ; अघिको बाटो OpenStreetMap मा छैन (तराईमा हराउन, नहरमा जान वा छुटेको हुन सक्छ)।"],
  "sum.zone": [", an area of {z} character", ", {z} स्वरूपको क्षेत्र"],
  "sum.thisstream": ["This stream", "यो खोल्सो"], "sum.and": [" and ", " र "],
  "f.raindrop": ["A raindrop falls at {ll}{el}{place}.", "वर्षाको थोपा {ll}{el}{place} मा खस्छ।"],
  "f.overland": ["It runs {km} downhill{drop} and reaches {river}{feeds}{at}.", "यो {km} ओरालो बगेर{drop} {river}{feeds}{at} मा पुग्छ।"],
  "f.drop": [" ({a} → {b} m)", " ({a} → {b} मिटर)"], "f.unnamedstream": ["an unnamed stream", "नाम नभएको खोल्सो"], "f.feeds": [" that feeds {r}", " (जसले {r} लाई पानी दिन्छ)"],
  "f.follows": ["It follows {river} for {km} to {where}.", "यो {river} लाई {km} पछ्याएर {where} पुग्छ।"], "f.where.border": ["the border", "सिमाना"], "f.where.sink": ["where the mapped course ends", "नक्सांकित बहावको अन्त्य"], "f.where.joins": ["its meeting with {r}", "{r} सँगको संगम"],
  "f.then": ["Then {river} carries it {km} further.", "त्यसपछि {river} ले यसलाई थप {km} बगाउँछ।"],
  "f.exit.border": ["The water leaves Nepal into India after {km} ({basin} basin), on its way to the Ganga.", "पानी {km} पछि नेपाल छोडेर भारततर्फ जान्छ ({basin} जलाधार), गंगातर्फ।"],
  "f.exit.sink": ["The mapped course ends after {km}; the water continues beyond what is mapped ({basin}).", "नक्सांकित बहाव {km} पछि सकिन्छ; पानी नक्सांकन भएको भन्दा अघि जारी रहन्छ ({basin})।"],
  "f.exit.total": ["Total mapped journey: {km}.", "कुल नक्सांकित यात्रा: {km}।"],
  "f.nodata": ["No terrain data for this point.", "यो ठाउँको भू-उचाइ तथ्याङ्क छैन।"], "f.nostream": ["No mapped stream within reach of this point (it may be outside Nepal).", "यो ठाउँ नजिक नक्सांकित खोल्सा छैन (नेपाल बाहिर हुन सक्छ)।"],
  "f.pit": ["The water collects in a depression (a lake, pond or flat) before reaching a mapped stream.", "पानी नक्सांकित खोल्सामा पुग्न अघि खाल्डो (ताल, पोखरी वा समथर) मा जम्मा हुन्छ।"],
  "f.loop": ["The water circles in a flat area before reaching a mapped stream.", "पानी नक्सांकित खोल्सामा पुग्न अघि समथर ठाउँमा घुमिरहन्छ।"],
  "f.long": ["The flow path is longer than 9,000 cells without reaching a mapped stream.", "बहावको बाटो ९,००० कोष्ठभन्दा लामो भए पनि नक्सांकित खोल्सा भेटिएन।"],
  "f.range": ["lat/lon must be inside Nepal's extent", "अक्षांश/देशान्तर नेपालको दायराभित्र हुनुपर्छ"],
  "unit.km": ["km", "कि.मी."], "unit.mkm": ["m/km", "मिटर/कि.मी."], "n.districts": ["Districts", "जिल्ला"], "at.pre": ["at {p} ", "{p} मा "], "unit.m": ["m", "मिटर"], "n.unnamedfeeds": ["Unnamed stream → {p}", "नाम नभएको खोल्सो → {p}"],
};

export function t(lang: Lang, key: string, p?: Record<string, string | number>): string {
  const e = D[key];
  let s = e ? e[lang === "ne" ? 1 : 0] : key;
  if (p) for (const k of Object.keys(p)) s = s.split(`{${k}}`).join(String(p[k]));
  return s;
}
export const hasKey = (key: string) => key in D;

/** Translate a data value (class, zone, basin, palika type) if known, else return it unchanged. */
export const tv = (lang: Lang, v: string | null | undefined) => (v && D[v] ? D[v][lang === "ne" ? 1 : 0] : v ?? "");

export const kmStr = (v: number | null | undefined, lang: Lang) =>
  v == null ? "n/a" : digits((v >= 100 ? v.toFixed(0) : v.toFixed(1)) + " ", lang) + t(lang, "unit.km");
export const mStr = (v: number | null | undefined, lang: Lang) => (v == null ? "n/a" : digits(v.toLocaleString("en"), lang) + " " + t(lang, "unit.m"));

/** Place names in the chosen language. Palika names have no Nepali source and stay in Latin script. */
export interface PlaceNames { districts: Record<string, string>; provinces: Record<string, string> }
export function placeStr(lang: Lang, p: { m: string; t: string | null; d: string; p: string } | null | undefined, names?: PlaceNames, withType = true): string {
  if (!p) return "";
  if (lang === "en") return `${withType && p.t ? `${p.m} ${tv("en", p.t)}` : p.m}, ${p.d}`;
  return `${p.m}${withType && p.t ? " " + tv("ne", p.t) : ""}, ${names?.districts[p.d] ?? p.d}`;
}
export const provStr = (lang: Lang, prov: string, names?: PlaceNames) => (lang === "ne" ? names?.provinces[prov] ?? tv("ne", prov) : prov);
