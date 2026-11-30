export type JournalLandmarkCategory =
  | 'all'
  | 'historic'
  | 'plaza_mall'
  | 'ancient_museum'
  | 'park_campus';

export interface LandmarkJournalMeta {
  category: Exclude<JournalLandmarkCategory, 'all'>;
  typology: string;
  streetLocation: string;
  curatorialNote: string;
  architecturalNote: string;
}

export const JOURNAL_CATEGORY_LABELS: Record<JournalLandmarkCategory, string> = {
  all: 'Tüm Mekanlar',
  historic: 'Tarihi Yapı & Çarşı',
  plaza_mall: 'Meydan, Bina & AVM',
  ancient_museum: 'Antik Kent & Müze',
  park_campus: 'Park & Kampüs',
};

export const LANDMARK_JOURNAL_META: Record<string, LandmarkJournalMeta> = {
  kentmeydani: {
    category: 'plaza_mall',
    typology: 'Kent Meydanı & Anıt',
    streetLocation: 'Adnan Menderes Blv. & İstasyon Blv. Kesişimi',
    curatorialNote:
      'Efeler kent merkezinin buluşma ekseni; Efeler Anıtı, dalgalanan bayrağı ve anıt önündeki turkuaz yansıtma havuzuyla şehir silüetinin odağını kurar.',
    architecturalNote:
      'Geniş traverten tören zemini, geometrik desenli yansıtma havuzu, kademeli anıt kaidesi ve çevresini saran palmiyeli yürüyüş bantlarıyla düzenlenmiştir.',
  },
  saribelediye: {
    category: 'plaza_mall',
    typology: 'Modern Kamu Binası',
    streetLocation: 'Güzelhisar Mah. · Hükümet Bulvarı',
    curatorialNote:
      'Hükümet Bulvarı aksında yükselen cam silindir gövdesiyle kentin çağdaş yönetim simgesi; ön avlusundaki Atatürk Anıtı ile meydan sürekliliği sağlar.',
    architecturalNote:
      'Eğrisel bronz-altın yansımalı cam cephe, kademeli dairesel üst kule ve dört basamaklı koyu granit kaideli ön avlu kompozisyonuyla öne çıkar.',
  },
  forumaydin: {
    category: 'plaza_mall',
    typology: 'Açık Hava Yaşam & AVM',
    streetLocation: 'Yedi Eylül Mah. · Doğu Çevre Bulvarı',
    curatorialNote:
      'Ege’nin açık sokak ve avlu kültürünü modern alışveriş mimarisine taşıyan Forum Aydın; palmiyeli yürüyüş aksları ve kafeleriyle gün boyu canlıdır.',
    architecturalNote:
      'İki katlı krem traverten ve terakota cepheli açık galeri kanatları, orta aks süs havuzu ve yüksek çelik-cam atriyum kanopisiyle bütünleşir.',
  },
  kipaavm: {
    category: 'plaza_mall',
    typology: 'Ticari Kompleks & AVM',
    streetLocation: 'Cumhuriyet – Kurtuluş Sınırı · İstasyon Bulvarı',
    curatorialNote:
      'İstasyon Bulvarı ile Atatürk Bulvarı bağlantısında konumlanan AVM; geniş açık otopark avlusu ve yatay hipermarket holüyle kentin günlük alışveriş durağıdır.',
    architecturalNote:
      'Geniş açıklıklı modern ticari kütle, karakteristik mavi-kırmızı cephe kuşağı ve şeffaf cam giydirmeli ana giriş saçağıyla tanımlanır.',
  },
  sevgiyolu: {
    category: 'plaza_mall',
    typology: 'Yaya Caddesi & Kültür Aksı',
    streetLocation: 'Güzelhisar – Hasanefendi Mah. · Sevgi Yolu',
    curatorialNote:
      'Adnan Menderes Bulvarı’ndan Yağcılar Caddesi’ne uzanan araçsız kültür aksı; sahafları, çiçekçileri ve akşam yürüyüşleriyle Efeler’in nabzını tutar.',
    architecturalNote:
      'Arnavut kaldırımlı zemin örgüsü, ferforje giriş takları, sıcak ışıklı ahşap pergolalar ve ritmik oturma nişleriyle ölçekli bir Ege pasajı oluşturur.',
  },
  beycamii: {
    category: 'historic',
    typology: '17. Yüzyıl Osmanlı Camii',
    streetLocation: 'Hasanefendi – Ramazan Paşa Mah. · Sevgi Yolu Yanı',
    curatorialNote:
      'Süleyman Bey tarafından 1683’te inşa ettirilen cami; merkezi konumu ve dengeli taş oranlarıyla tarihi Efeler çarşı silüetinin temel taşıdır.',
    architecturalNote:
      'Sekizgen kasnağa oturan kurşun kaplı ana kubbe, üç küçük kubbeli son cemaat revakı ve ince taş gövdeli tek şerefeli minaresiyle Klasik Osmanlı üslubundadır.',
  },
  ramazanpasa: {
    category: 'historic',
    typology: 'Osmanlı Camii & Çarşı',
    streetLocation: 'Hasanefendi – Ramazan Paşa Mah. · Doğu Gazi Blv. Yakını',
    curatorialNote:
      '1595 tarihli Ramazan Paşa Camii, etrafını saran eski esnaf sokakları ve kiremit çatılı dükkan dokusuyla Aydın’ın yaşayan ticaret hafızasıdır.',
    architecturalNote:
      'Kare planlı harim, tek kubbeli örtü, sivri kemerli son cemaat galerisi ve çevresindeki alaturka kiremitli çarşı kanatlarıyla bütüncül bir avlu kurar.',
  },
  cihanoglu: {
    category: 'historic',
    typology: 'Osmanlı Barok Külliyesi',
    streetLocation: 'Köprülü – Veysipaşa Mah. · Çankaya Caddesi',
    curatorialNote:
      '1756’da Cihanoğulları ailesince yaptırılan külliye; cami, medrese odaları, şadırvan ve savunma amaçlı taş kulesiyle Batı Anadolu’da nadir bir örnektir.',
    architecturalNote:
      'Dalgalı barok alınlıklar, avluyu çevreleyen sivri kemerli medrese revakları ve köşede yükselen mazgallı Cihanoğlu Kulesi mimari bütünlük sunar.',
  },
  nasuhpasa: {
    category: 'historic',
    typology: 'Osmanlı Kervansaray & Han',
    streetLocation: 'Köprülü – Veysipaşa Mah. · Zincirli Han Sokak',
    curatorialNote:
      '1708 tarihli Nasuh Paşa Külliyesi bünyesindeki Zincirli Han; tarih boyunca kervan yollarının konaklama ve ticaret durağı olarak hizmet vermiştir.',
    architecturalNote:
      'Sıralı kesme taş ve tuğla almaşık duvar örgüsü, iki katlı revaklı iç avlu, geniş saçaklı kiremit çatı ve ortadaki sekizgen şadırvanla karakterizedir.',
  },
  yagcilarici: {
    category: 'historic',
    typology: 'Geleneksel Arasta Çarşısı',
    streetLocation: 'Cuma Mah. · Gazi Bulvarı – Çankaya Cd. Arası',
    curatorialNote:
      'Zeytinyağı küpleri, baharatçıları ve incir tezgahlarıyla 19. yüzyıl esnaf geleneğini sürdüren Yağcılar İçi, kentin en özgün açık çarşı dokusudur.',
    architecturalNote:
      'Kesme taş giriş kemeri, iki paralel revaklı dükkan sırası, çizgili esnaf tenteleri ve orta avlu şadırvanıyla geleneksel Ege arasta tipolojisini korur.',
  },
  trengari: {
    category: 'historic',
    typology: 'Tarihi Demiryolu İstasyonu',
    streetLocation: 'Kurtuluş Mah. · İstasyon Bulvarı Güneyi',
    curatorialNote:
      'Anadolu’nun ilk demiryolu hattı İzmir–Aydın güzergahının 1882 tarihli istasyonu; nostaljik peronu ve taş cephesiyle kentin sanayi dönemi mirasıdır.',
    architecturalNote:
      'Üçgen alınlıklı merkezi saat bölümü, yüksek yuvarlak kemerli pencereler, kırma kiremit çatı ve dökme demir peron sundurması özgün halini yansıtır.',
  },
  ortamahalle: {
    category: 'historic',
    typology: 'Tarihi Mahalle & Çeşme',
    streetLocation: 'Orta Mahalle · Tabakhane Deresi Doğu Yakası',
    curatorialNote:
      'Tabakhane Deresi üzerindeki taş köprülerle merkeze bağlanan Orta Mahalle; yokuşlu taş sokakları ve çeşmesiyle geleneksel komşuluk dokusunu yaşatır.',
    architecturalNote:
      'Kemerli mermer mahalle çeşmesi, cumbalı ahşap karkas konutlar, üzüm asmalı avlu duvarları ve kiremit çatılar 19. yüzyıl sivil mimarisini temsil eder.',
  },
  tralleis: {
    category: 'ancient_museum',
    typology: 'Roma Dönemi Gymnasion',
    streetLocation: 'Kalfaköy Sırtları · Tralleis Antik Yolu',
    curatorialNote:
      'Aydın ovasına kuzeybatı sırtından bakan Tralleis’in simgesi Üç Gözler; MS 2. yüzyıla tarihlenen büyük Roma gymnasionunun anıtsal giriş kalıntısıdır.',
    architecturalNote:
      'Dev kesme traverten bloklarla örülü üç yüksek yuvarlak kemer, profilli pilastr başlıkları ve üst friz taşları antik mühendislik ölçeğini gözler önüne serer.',
  },
  magnesia: {
    category: 'ancient_museum',
    typology: 'Hellenistik Tapınak & Agora',
    streetLocation: 'Germencik Aksı · Batı İzmir Yolu',
    curatorialNote:
      'Mimar Hermogenes’in pseudodipteros planıyla antik mimarlık tarihine geçen Artemis Leukophryene Tapınağı ve kutsal agorasıyla Aydın’ın batı kapısıdır.',
    architecturalNote:
      'Üç basamaklı mermer krepidoma üzerinde yükselen altı sütunlu İyon tapınak cephesi, yan stoa kanatları ve menderes desenli zemin mozaikleriyle tanınır.',
  },
  arkeolojimuzesi: {
    category: 'ancient_museum',
    typology: 'Çağdaş Arkeoloji Müzesi',
    streetLocation: 'Ilıcabaşı Mah. · Müze Bulvarı',
    curatorialNote:
      'Tralleis, Magnesia, Nysa, Alinda ve Alabanda kazılarından çıkarılan heykeller, Roma mozaikleri ve sikke koleksiyonlarını tek çatı altında sergiler.',
    architecturalNote:
      'Traverten kaplı anıtsal sütunlu giriş cephesi, gün ışığı alan cam sergi atriyumu ve açık hava antik sütun başlıkları bahçesiyle kurgulanmıştır.',
  },
  tekstilpark: {
    category: 'park_campus',
    typology: 'Endüstri Mirası & Kent Parkı',
    streetLocation: 'Orta Mahalle · Sümerbank / Doğu Bulvarı',
    curatorialNote:
      '1950’lerden kalan eski Sümerbank Basma ve Tekstil Fabrikası yerleşkesinin kamusal parka dönüştürülmesiyle oluşan geniş yeşil dinlenme alanıdır.',
    architecturalNote:
      'Testere dişli (sawtooth) çatılı kırmızı tuğla dokuma holü, yüksek tuğla fabrika bacası, gölet ve palmiyeli yürüyüş parkurları bir arada korunmuştur.',
  },
  nevzatbicerpark: {
    category: 'park_campus',
    typology: 'Kent Parkı & Amfi Tiyatro',
    streetLocation: 'Cumhuriyet Mah. · Atatürk Blv. – Mimar Sinan Aksı',
    curatorialNote:
      'Cumhuriyet Mahallesi’nde yer alan geniş rekreasyon alanı; süs havuzu, açık hava amfisi ve spor sahalarıyla kentin en hareketli sosyal buluşma parkıdır.',
    architecturalNote:
      'Çim adalar arasına örülen traverten patikalar, kademeli süs havuzu, yarım daire taş amfi basamakları ve ahşap pergola kafesiyle kurgulanmıştır.',
  },
  pinarbasi: {
    category: 'park_campus',
    typology: 'Mesire Alanı & Seyir Terası',
    streetLocation: 'Pınarbaşı · Aydın Dağları Kuzey Yamacı',
    curatorialNote:
      'Kızılçam ve zeytin ağaçlarının gölgesindeki doğal pınarları ve Aydın ovasına hakim panoramik manzarasıyla kentin en dingin doğa durağıdır.',
    architecturalNote:
      'Doğal taş kemerli pınar çeşmesi, ahşap giriş takı, gölgelikli kamelyalar ve ovaya açılan ahşap korkuluklu seyir balkonuyla yamaca yaslanır.',
  },
  universite: {
    category: 'park_campus',
    typology: 'Üniversite Yerleşkesi',
    streetLocation: 'Aytepe Sırtları · ADÜ Kampüs Yolu',
    curatorialNote:
      'Tabakhane vadisinden kuzeydoğuya tırmanan Aytepe sırtlarındaki Aydın Adnan Menderes Üniversitesi yerleşkesi; ovaya bakan teraslarıyla gençlik merkezidir.',
    architecturalNote:
      'Anıtsal taş giriş takı, yamaca kademeli yerleşen sütunlu rektörlük cephesi, sekizgen tamburlu kütüphane kubbesi ve traverten yürüyüş akslarından oluşur.',
  },
};
