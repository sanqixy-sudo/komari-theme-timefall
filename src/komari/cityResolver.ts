import type { NodeBasicInfo, ResolvedNodeGeo } from "./types";
import type { Lang } from "../meridian/i18n.ts";
import { cityKey } from "./cityKey.ts";
import { regionalCityName } from "./cityNames.ts";
import { ATLAS_REGION_COORDINATES } from "./atlasGeoData.ts";
import { getNodePublicIps, parseCoordinate, type IpCityLocation } from "./ipGeo.ts";

const REGIONAL_INDICATOR_START = 0x1f1e6;
const REGIONAL_INDICATOR_END = 0x1f1ff;
const ASCII_ALPHA_START = 0x41;

export function resolveCountryCode(region: string | null | undefined): string {
  if (!region) return "UN";
  const trimmed = region.trim();
  if (/^(?:Antarctica|南[极極]洲?)$/i.test(trimmed)) return "AQ";
  if (!trimmed || trimmed === "🇺🇳" || trimmed === "🌐") return "UN";

  const chars = Array.from(trimmed);
  if (chars.length === 2) {
    const cp1 = chars[0].codePointAt(0);
    const cp2 = chars[1].codePointAt(0);
    if (
      cp1 !== undefined &&
      cp2 !== undefined &&
      cp1 >= REGIONAL_INDICATOR_START &&
      cp1 <= REGIONAL_INDICATOR_END &&
      cp2 >= REGIONAL_INDICATOR_START &&
      cp2 <= REGIONAL_INDICATOR_END
    ) {
      return (
        String.fromCodePoint(cp1 - REGIONAL_INDICATOR_START + ASCII_ALPHA_START) +
        String.fromCodePoint(cp2 - REGIONAL_INDICATOR_START + ASCII_ALPHA_START)
      );
    }
  }
  if (/^[a-zA-Z]{2}$/.test(trimmed)) {
    const code = trimmed.toUpperCase();
    return code === "UK" ? "GB" : code;
  }
  return "UN";
}

interface CityEntry {
  country: string;
  nameEn: string;
  nameZh: string;
  nameHant?: string;
  lat: number;
  lng: number;
  /** Keywords checked case-insensitively. Short 2-3 char tokens use boundary matching. */
  keys: string[];
}

const GLOBAL_VPS_CITIES: CityEntry[] = [
  // United States - West Coast
  { country: "US", nameEn: "Los Angeles", nameZh: "洛杉矶", nameHant: "洛杉磯", lat: 34.052, lng: -118.244, keys: ["los angeles", "洛杉矶", "lax", "la", "socal", "dc6", "dc9", "dc2", "dc3", "dc4", "dc8"] },
  { country: "US", nameEn: "San Jose", nameZh: "圣何塞", nameHant: "聖何塞", lat: 37.338, lng: -121.886, keys: ["san jose", "圣何塞", "圣荷西", "sjc", "silicon valley", "硅谷"] },
  { country: "US", nameEn: "Santa Clara", nameZh: "圣克拉拉", nameHant: "聖克拉拉", lat: 37.354, lng: -121.955, keys: ["santa clara", "圣克拉拉"] },
  { country: "US", nameEn: "Fremont", nameZh: "弗里蒙特", nameHant: "弗裡蒙特", lat: 37.548, lng: -121.989, keys: ["fremont", "弗里蒙特", "fmt"] },
  { country: "US", nameEn: "San Francisco", nameZh: "旧金山", nameHant: "舊金山", lat: 37.775, lng: -122.419, keys: ["san francisco", "旧金山", "三藩", "sfo"] },
  { country: "US", nameEn: "Seattle", nameZh: "西雅图", nameHant: "西雅圖", lat: 47.606, lng: -122.332, keys: ["seattle", "西雅图", "sea"] },
  { country: "US", nameEn: "Portland", nameZh: "波特兰", nameHant: "波特蘭", lat: 45.515, lng: -122.679, keys: ["portland", "波特兰", "pdx", "hillsboro", "oregon", "俄勒冈"] },
  { country: "US", nameEn: "Las Vegas", nameZh: "拉斯维加斯", nameHant: "拉斯維加斯", lat: 36.169, lng: -115.14, keys: ["las vegas", "拉斯维加斯", "vegas", "las"] },
  { country: "US", nameEn: "Phoenix", nameZh: "凤凰城", nameHant: "鳳凰城", lat: 33.448, lng: -112.074, keys: ["phoenix", "凤凰城", "phx", "arizona"] },
  // United States - Mountain & Central
  { country: "US", nameEn: "Salt Lake City", nameZh: "盐湖城", nameHant: "鹽湖城", lat: 40.761, lng: -111.891, keys: ["salt lake", "盐湖城", "slc", "utah"] },
  { country: "US", nameEn: "Denver", nameZh: "丹佛", lat: 39.739, lng: -104.99, keys: ["denver", "丹佛", "den"] },
  { country: "US", nameEn: "Dallas", nameZh: "达拉斯", nameHant: "達拉斯", lat: 32.777, lng: -96.797, keys: ["dallas", "达拉斯", "dfw"] },
  { country: "US", nameEn: "Houston", nameZh: "休斯顿", nameHant: "休斯頓", lat: 29.76, lng: -95.37, keys: ["houston", "休斯顿", "iah"] },
  { country: "US", nameEn: "Austin", nameZh: "奥斯汀", nameHant: "奧斯汀", lat: 30.267, lng: -97.743, keys: ["austin", "奥斯汀", "aus"] },
  { country: "US", nameEn: "Chicago", nameZh: "芝加哥", lat: 41.878, lng: -87.63, keys: ["chicago", "芝加哥", "ord", "chi"] },
  { country: "US", nameEn: "Kansas City", nameZh: "堪萨斯城", nameHant: "堪薩斯城", lat: 39.099, lng: -94.578, keys: ["kansas", "堪萨斯", "mci"] },
  // United States - East Coast
  { country: "US", nameEn: "New York", nameZh: "纽约", nameHant: "紐約", lat: 40.713, lng: -74.006, keys: ["new york", "纽约", "nyc", "jfk", "lga"] },
  { country: "US", nameEn: "Newark", nameZh: "纽瓦克", nameHant: "紐瓦克", lat: 40.736, lng: -74.172, keys: ["newark", "纽瓦克", "ewr", "secaucus", "piscataway"] },
  { country: "US", nameEn: "Ashburn", nameZh: "阿什本", lat: 39.044, lng: -77.487, keys: ["ashburn", "阿什本", "iad", "us east 1", "virginia", "弗吉尼亚", "manassas", "vint hill"] },
  { country: "US", nameEn: "Washington, DC", nameZh: "华盛顿特区", nameHant: "華盛頓特區", lat: 38.907, lng: -77.037, keys: ["washington dc", "华盛顿特区", "dca"] },
  { country: "US", nameEn: "Buffalo", nameZh: "水牛城", lat: 42.886, lng: -78.878, keys: ["buffalo", "水牛城", "buf"] },
  { country: "US", nameEn: "Boston", nameZh: "波士顿", nameHant: "波士頓", lat: 42.36, lng: -71.059, keys: ["boston", "波士顿", "bos"] },
  { country: "US", nameEn: "Atlanta", nameZh: "亚特兰大", nameHant: "亞特蘭大", lat: 33.749, lng: -84.388, keys: ["atlanta", "亚特兰大", "atl"] },
  { country: "US", nameEn: "Miami", nameZh: "迈阿密", nameHant: "邁阿密", lat: 25.762, lng: -80.192, keys: ["miami", "迈阿密", "mia"] },
  { country: "US", nameEn: "Honolulu", nameZh: "檀香山", lat: 21.307, lng: -157.858, keys: ["honolulu", "檀香山", "hawaii", "hnl"] },

  // Canada
  { country: "CA", nameEn: "Toronto", nameZh: "多伦多", nameHant: "多倫多", lat: 43.653, lng: -79.383, keys: ["toronto", "多伦多", "yyz"] },
  { country: "CA", nameEn: "Vancouver", nameZh: "温哥华", nameHant: "溫哥華", lat: 49.283, lng: -123.121, keys: ["vancouver", "温哥华", "yvr"] },
  { country: "CA", nameEn: "Montreal", nameZh: "蒙特利尔", nameHant: "蒙特利爾", lat: 45.502, lng: -73.567, keys: ["montreal", "蒙特利尔", "yul", "beauharnois", "bhs"] },
  { country: "CA", nameEn: "Calgary", nameZh: "卡尔加里", nameHant: "卡爾加里", lat: 51.045, lng: -114.072, keys: ["calgary", "卡尔加里", "yyc"] },

  // China Mainland, HK, MO, TW
  { country: "CN", nameEn: "Beijing", nameZh: "北京", lat: 39.904, lng: 116.407, keys: ["beijing", "北京", "pek", "bjs"] },
  { country: "CN", nameEn: "Shanghai", nameZh: "上海", lat: 31.23, lng: 121.474, keys: ["shanghai", "上海", "sha", "pvg"] },
  { country: "CN", nameEn: "Guangzhou", nameZh: "广州", nameHant: "廣州", lat: 23.129, lng: 113.264, keys: ["guangzhou", "广州", "can"] },
  { country: "CN", nameEn: "Shenzhen", nameZh: "深圳", lat: 22.543, lng: 114.058, keys: ["shenzhen", "深圳", "szx"] },
  { country: "CN", nameEn: "Hangzhou", nameZh: "杭州", lat: 30.274, lng: 120.155, keys: ["hangzhou", "杭州", "hgh"] },
  { country: "CN", nameEn: "Chengdu", nameZh: "成都", lat: 30.573, lng: 104.067, keys: ["chengdu", "成都", "ctu"] },
  { country: "CN", nameEn: "Chongqing", nameZh: "重庆", nameHant: "重慶", lat: 29.563, lng: 106.552, keys: ["chongqing", "重庆", "ckg"] },
  { country: "CN", nameEn: "Wuhan", nameZh: "武汉", nameHant: "武漢", lat: 30.593, lng: 114.305, keys: ["wuhan", "武汉", "wuh"] },
  { country: "CN", nameEn: "Nanjing", nameZh: "南京", lat: 32.06, lng: 118.797, keys: ["nanjing", "南京", "nkg"] },
  { country: "CN", nameEn: "Xi'an", nameZh: "西安", lat: 34.342, lng: 108.94, keys: ["xian", "xi'an", "西安", "xiy"] },
  { country: "CN", nameEn: "Qingdao", nameZh: "青岛", nameHant: "青島", lat: 36.067, lng: 120.383, keys: ["qingdao", "青岛", "tao"] },
  { country: "CN", nameEn: "Suzhou", nameZh: "苏州", nameHant: "蘇州", lat: 31.299, lng: 120.585, keys: ["suzhou", "苏州"] },
  { country: "CN", nameEn: "Ningbo", nameZh: "宁波", nameHant: "寧波", lat: 29.868, lng: 121.544, keys: ["ningbo", "宁波"] },
  { country: "CN", nameEn: "Xiamen", nameZh: "厦门", nameHant: "廈門", lat: 24.479, lng: 118.089, keys: ["xiamen", "厦门", "xmn"] },
  { country: "HK", nameEn: "Hong Kong", nameZh: "香港", lat: 22.319, lng: 114.169, keys: ["hong kong", "hongkong", "香港", "hkg", "hk"] },
  { country: "MO", nameEn: "Macau", nameZh: "澳门", nameHant: "澳門", lat: 22.199, lng: 113.544, keys: ["macau", "macao", "澳门", "mfm"] },
  { country: "TW", nameEn: "Taipei", nameZh: "台北", nameHant: "臺北", lat: 25.033, lng: 121.565, keys: ["taipei", "台北", "台湾", "taiwan", "tpe", "changhua", "彰化"] },
  { country: "TW", nameEn: "Kaohsiung", nameZh: "高雄", lat: 22.627, lng: 120.301, keys: ["kaohsiung", "高雄", "khh"] },

  // Japan & Korea & APAC
  { country: "JP", nameEn: "Tokyo", nameZh: "东京", nameHant: "東京", lat: 35.676, lng: 139.65, keys: ["tokyo", "东京", "tyo", "nrt", "hnd"] },
  { country: "JP", nameEn: "Osaka", nameZh: "大阪", lat: 34.694, lng: 135.502, keys: ["osaka", "大阪", "osa", "kix"] },
  { country: "JP", nameEn: "Sapporo", nameZh: "札幌", lat: 43.062, lng: 141.354, keys: ["sapporo", "札幌", "cts"] },
  { country: "JP", nameEn: "Fukuoka", nameZh: "福冈", nameHant: "福岡", lat: 33.59, lng: 130.402, keys: ["fukuoka", "福冈", "fuk"] },
  { country: "KR", nameEn: "Seoul", nameZh: "首尔", nameHant: "首爾", lat: 37.567, lng: 126.978, keys: ["seoul", "首尔", "韩国", "icn", "sel", "chuncheon"] },
  { country: "SG", nameEn: "Singapore", nameZh: "新加坡", lat: 1.352, lng: 103.82, keys: ["singapore", "新加坡", "狮城", "sin", "sgp"] },
  { country: "AU", nameEn: "Sydney", nameZh: "悉尼", lat: -33.869, lng: 151.209, keys: ["sydney", "悉尼", "syd"] },
  { country: "AU", nameEn: "Melbourne", nameZh: "墨尔本", nameHant: "墨爾本", lat: -37.814, lng: 144.963, keys: ["melbourne", "墨尔本", "mel"] },
  { country: "AU", nameEn: "Perth", nameZh: "珀斯", lat: -31.951, lng: 115.861, keys: ["perth", "珀斯", "per"] },
  { country: "NZ", nameEn: "Auckland", nameZh: "奥克兰", nameHant: "奧克蘭", lat: -36.849, lng: 174.763, keys: ["auckland", "奥克兰", "akl"] },
  { country: "IN", nameEn: "Mumbai", nameZh: "孟买", nameHant: "孟買", lat: 19.076, lng: 72.878, keys: ["mumbai", "孟买", "bom"] },
  { country: "IN", nameEn: "Bangalore", nameZh: "班加罗尔", nameHant: "班加羅爾", lat: 12.972, lng: 77.595, keys: ["bangalore", "bengaluru", "班加罗尔", "blr"] },
  { country: "TH", nameEn: "Bangkok", nameZh: "曼谷", lat: 13.756, lng: 100.502, keys: ["bangkok", "曼谷", "bkk"] },
  { country: "VN", nameEn: "Ho Chi Minh", nameZh: "胡志明市", lat: 10.823, lng: 106.63, keys: ["ho chi minh", "saigon", "胡志明", "sgn"] },
  { country: "VN", nameEn: "Hanoi", nameZh: "河内", nameHant: "河內", lat: 21.028, lng: 105.854, keys: ["hanoi", "河内", "han"] },
  { country: "MY", nameEn: "Kuala Lumpur", nameZh: "吉隆坡", lat: 3.139, lng: 101.687, keys: ["kuala lumpur", "吉隆坡", "kul"] },
  { country: "ID", nameEn: "Jakarta", nameZh: "雅加达", nameHant: "雅加達", lat: -6.209, lng: 106.846, keys: ["jakarta", "雅加达", "cgk"] },
  { country: "PH", nameEn: "Manila", nameZh: "马尼拉", nameHant: "馬尼拉", lat: 14.599, lng: 120.984, keys: ["manila", "马尼拉", "mnl"] },

  // Europe
  { country: "DE", nameEn: "Frankfurt", nameZh: "法兰克福", nameHant: "法蘭克福", lat: 50.111, lng: 8.682, keys: ["frankfurt", "法兰克福", "fra"] },
  { country: "DE", nameEn: "Nuremberg", nameZh: "纽伦堡", nameHant: "紐倫堡", lat: 49.453, lng: 11.077, keys: ["nuremberg", "nürnberg", "纽伦堡", "nue", "nbg"] },
  { country: "DE", nameEn: "Falkenstein", nameZh: "法尔肯施泰因", nameHant: "法爾肯施泰因", lat: 50.478, lng: 12.366, keys: ["falkenstein", "法尔肯施泰因", "fsn"] },
  { country: "DE", nameEn: "Berlin", nameZh: "柏林", lat: 52.52, lng: 13.405, keys: ["berlin", "柏林", "ber"] },
  { country: "DE", nameEn: "Munich", nameZh: "慕尼黑", lat: 48.135, lng: 11.582, keys: ["munich", "慕尼黑", "muc"] },
  { country: "GB", nameEn: "London", nameZh: "伦敦", nameHant: "倫敦", lat: 51.507, lng: -0.128, keys: ["london", "伦敦", "lon", "lhr"] },
  { country: "GB", nameEn: "Manchester", nameZh: "曼彻斯特", nameHant: "曼徹斯特", lat: 53.481, lng: -2.242, keys: ["manchester", "曼彻斯特", "man"] },
  { country: "NL", nameEn: "Amsterdam", nameZh: "阿姆斯特丹", lat: 52.368, lng: 4.904, keys: ["amsterdam", "阿姆斯特丹", "ams"] },
  { country: "FR", nameEn: "Paris", nameZh: "巴黎", lat: 48.857, lng: 2.352, keys: ["paris", "巴黎", "cdg", "par"] },
  { country: "FR", nameEn: "Roubaix", nameZh: "鲁贝", nameHant: "魯貝", lat: 50.692, lng: 3.175, keys: ["roubaix", "鲁贝", "rbx"] },
  { country: "FR", nameEn: "Gravelines", nameZh: "格拉沃利讷", nameHant: "格拉沃利訥", lat: 50.987, lng: 2.128, keys: ["gravelines", "格拉沃利讷", "gra"] },
  { country: "FR", nameEn: "Strasbourg", nameZh: "斯特拉斯堡", lat: 48.573, lng: 7.752, keys: ["strasbourg", "斯特拉斯堡", "sbg"] },
  { country: "FR", nameEn: "Marseille", nameZh: "马赛", nameHant: "馬賽", lat: 43.297, lng: 5.37, keys: ["marseille", "马赛", "mrs"] },
  { country: "LU", nameEn: "Luxembourg", nameZh: "卢森堡", nameHant: "盧森堡", lat: 49.612, lng: 6.132, keys: ["luxembourg", "卢森堡", "lux"] },
  { country: "RO", nameEn: "Bucharest", nameZh: "布加勒斯特", lat: 44.427, lng: 26.103, keys: ["bucharest", "布加勒斯特", "otp"] },
  { country: "BG", nameEn: "Sofia", nameZh: "索非亚", nameHant: "索非亞", lat: 42.698, lng: 23.322, keys: ["sofia", "索非亚", "sof"] },
  { country: "CH", nameEn: "Zurich", nameZh: "苏黎世", nameHant: "蘇黎世", lat: 47.377, lng: 8.542, keys: ["zurich", "苏黎世", "zrh", "switzerland", "瑞士"] },
  { country: "AT", nameEn: "Vienna", nameZh: "维也纳", nameHant: "維也納", lat: 48.208, lng: 16.374, keys: ["vienna", "维也纳", "vie"] },
  { country: "IT", nameEn: "Milan", nameZh: "米兰", nameHant: "米蘭", lat: 45.464, lng: 9.19, keys: ["milan", "米兰", "mxp", "mil"] },
  { country: "ES", nameEn: "Madrid", nameZh: "马德里", nameHant: "馬德里", lat: 40.417, lng: -3.704, keys: ["madrid", "马德里", "mad"] },
  { country: "SE", nameEn: "Stockholm", nameZh: "斯德哥尔摩", nameHant: "斯德哥爾摩", lat: 59.329, lng: 18.069, keys: ["stockholm", "斯德哥尔摩", "arn", "sto"] },
  { country: "FI", nameEn: "Helsinki", nameZh: "赫尔辛基", nameHant: "赫爾辛基", lat: 60.17, lng: 24.938, keys: ["helsinki", "赫尔辛基", "hel", "finland", "芬兰"] },
  { country: "NO", nameEn: "Oslo", nameZh: "奥斯陆", nameHant: "奧斯陸", lat: 59.914, lng: 10.752, keys: ["oslo", "奥斯陆", "osl"] },
  { country: "PL", nameEn: "Warsaw", nameZh: "华沙", nameHant: "華沙", lat: 52.23, lng: 21.012, keys: ["warsaw", "华沙", "waw"] },
  { country: "IE", nameEn: "Dublin", nameZh: "都柏林", lat: 53.35, lng: -6.26, keys: ["dublin", "都柏林", "dub"] },
  { country: "RU", nameEn: "Moscow", nameZh: "莫斯科", lat: 55.756, lng: 37.617, keys: ["moscow", "莫斯科", "mow", "svo"] },
  { country: "RU", nameEn: "St. Petersburg", nameZh: "圣彼得堡", nameHant: "聖彼得堡", lat: 59.931, lng: 30.361, keys: ["petersburg", "圣彼得堡", "led"] },
  { country: "RU", nameEn: "Khabarovsk", nameZh: "伯力", lat: 48.48, lng: 135.072, keys: ["khabarovsk", "伯力", "khv", "vladivostok", "海参崴"] },
  { country: "TR", nameEn: "Istanbul", nameZh: "伊斯坦布尔", nameHant: "伊斯坦布爾", lat: 41.008, lng: 28.978, keys: ["istanbul", "伊斯坦布尔", "ist"] },

  // Middle East, LATAM, Africa
  { country: "AE", nameEn: "Dubai", nameZh: "迪拜", lat: 25.205, lng: 55.271, keys: ["dubai", "迪拜", "dxb"] },
  { country: "IL", nameEn: "Tel Aviv", nameZh: "特拉维夫", nameHant: "特拉維夫", lat: 32.085, lng: 34.782, keys: ["tel aviv", "特拉维夫", "tlv"] },
  { country: "BR", nameEn: "Sao Paulo", nameZh: "圣保罗", nameHant: "聖保羅", lat: -23.551, lng: -46.633, keys: ["sao paulo", "圣保罗", "gru"] },
  { country: "CL", nameEn: "Santiago", nameZh: "圣地亚哥", nameHant: "聖地亞哥", lat: -33.449, lng: -70.669, keys: ["santiago", "圣地亚哥", "scl"] },
  { country: "MX", nameEn: "Mexico City", nameZh: "墨西哥城", lat: 19.433, lng: -99.133, keys: ["mexico", "墨西哥城", "mex"] },
  { country: "ZA", nameEn: "Johannesburg", nameZh: "约翰内斯堡", nameHant: "約翰內斯堡", lat: -26.204, lng: 28.047, keys: ["johannesburg", "约翰内斯堡", "jnb"] },
];


const coreNames = new Map(GLOBAL_VPS_CITIES.map(city => [cityKey(city.country, city.nameEn), city]));

function displayCity(city: CityEntry, lang: Lang) {
  if (lang === "en") return city.nameEn;
  return lang === "zh-Hant" && city.nameHant ? city.nameHant : city.nameZh;
}

const regionNames = {
  "zh-Hans": new Intl.DisplayNames("zh-Hans", { type: "region", style: "short" }),
  "zh-Hant": new Intl.DisplayNames("zh-Hant", { type: "region", style: "short" }),
  en: new Intl.DisplayNames("en", { type: "region" }),
};
const LOCATION_TAG = /(?:^|[^a-z0-9])loc:\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?![a-z0-9.])/i;

function normalizeCityText(text: string): string {
  return text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
    .replace(/['’]/g, "").replace(/[^a-z0-9\p{Script=Han}]+/gu, " ").trim();
}

const cityKeywords = GLOBAL_VPS_CITIES.map((city) => ({
  city,
  keywords: city.keys.map((key) => {
    const normalized = normalizeCityText(key);
    const compact = normalized.replaceAll(" ", "");
    const isHan = /\p{Script=Han}/u.test(normalized);
    const pattern = isHan ? null : new RegExp(`(?:^| )(?:${normalized}|${compact})(?:\\d+)?(?= |$)`);
    return { normalized, length: compact.length, pattern };
  }),
}));

function findCityByText(text: string, countryCode: string, allowShort = countryCode !== "UN"): CityEntry | undefined {
  const lower = normalizeCityText(text);
  const words = lower.replace(/[^a-z0-9]+/g, " ");
  let bestScore = 0;
  let bestCity: CityEntry | undefined;

  for (const { city, keywords } of cityKeywords) {
    if (countryCode !== "UN" && city.country !== countryCode) continue;

    for (const { normalized, length, pattern } of keywords) {
      if (length <= bestScore || (!allowShort && pattern && length < 3)) continue;
      if (pattern ? pattern.test(words) : lower.includes(normalized)) {
        bestScore = length;
        bestCity = city;
      }
    }
  }
  return bestCity;
}

function parseCustomCoordinates(raw?: string): Record<string, unknown> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {
    // Ignore invalid user JSON.
  }
  return {};
}

function makeLocation(
  uuid: string,
  lat: number,
  lng: number,
  countryCode: string,
  cityLabel: string,
  source: ResolvedNodeGeo["source"],
  originalCity?: string,
): ResolvedNodeGeo {
  if (countryCode === "UN" && lat <= -60) countryCode = "AQ";
  return {
    uuid, lat, lng, countryCode, cityLabel, source, originalCity,
    clusterKey: source === "country" ? countryCode : `${lat.toFixed(1)},${lng.toFixed(1)}`,
  };
}

export function resolveNodesGeo(
  nodes: NodeBasicInfo[],
  customCoordinatesJson: string | undefined,
  lang: Lang,
): Map<string, ResolvedNodeGeo> {
  const customMap = parseCustomCoordinates(customCoordinatesJson);
  const result = new Map<string, ResolvedNodeGeo>();

  for (const node of nodes) {
    const countryCode = resolveCountryCode(node.region);
    const override = customMap[node.uuid] ?? customMap[node.name];
    const fields = [node.name, node.tags, node.group, node.public_remark, node.remark].filter(
      (field): field is string => typeof field === "string" && field.trim().length > 0,
    );

    // UUID/name overrides take priority over loc: tags and automatic results.
    const coordinates = Array.isArray(override) && override.length === 2
      ? override
      : undefined;
    const lat = parseCoordinate(coordinates?.[0], 90);
    const lng = parseCoordinate(coordinates?.[1], 180);
    if (lat !== null && lng !== null) {
      result.set(node.uuid, makeLocation(
        node.uuid, lat, lng, countryCode, `${lat.toFixed(2)}, ${lng.toFixed(2)}`, "explicit",
      ));
      continue;
    }

    const customCity = typeof override === "string" && override.trim()
      ? (findCityByText(override, countryCode) ?? findCityByText(override, "UN", true))
      : undefined;
    if (customCity) {
      result.set(node.uuid, makeLocation(
        node.uuid, customCity.lat, customCity.lng, customCity.country,
        displayCity(customCity, lang), "explicit", customCity.nameEn,
      ));
      continue;
    }

    for (const field of fields) {
      const tag = field.match(LOCATION_TAG);
      const tagLat = parseCoordinate(tag?.[1], 90);
      const tagLng = parseCoordinate(tag?.[2], 180);
      if (tagLat !== null && tagLng !== null) {
        result.set(node.uuid, makeLocation(
          node.uuid, tagLat, tagLng, countryCode, `${tagLat.toFixed(2)}, ${tagLng.toFixed(2)}`, "explicit",
        ));
        break;
      }
    }
    if (result.has(node.uuid)) continue;

    const city =
      fields.map((field) => findCityByText(field, countryCode)).find(Boolean) ??
      (countryCode !== "UN" && countryCode !== "AQ"
        ? fields.map((field) => findCityByText(field, "UN", false)).find(Boolean)
        : undefined);
    if (city) {
      result.set(node.uuid, makeLocation(
        node.uuid, city.lat, city.lng, city.country, displayCity(city, lang), "city", city.nameEn,
      ));
      continue;
    }

    const region = ATLAS_REGION_COORDINATES[countryCode];
    if (region) {
      const label = regionNames[lang].of(countryCode) ?? countryCode;
      const isCityState = /^(?:SG|HK|MO|LU|MC|VA|SM|GI)$/.test(countryCode);
      result.set(node.uuid, makeLocation(node.uuid, ...region, countryCode, label, isCityState ? "city" : "country"));
    }
  }

  return result;
}

export function applyIpCityLocations(
  nodes: NodeBasicInfo[],
  localLocations: Map<string, ResolvedNodeGeo>,
  ipLocations: Map<string, IpCityLocation>,
  lang: Lang,
): Map<string, ResolvedNodeGeo> {
  if (ipLocations.size === 0) return localLocations;

  const result = new Map(localLocations);
  for (const node of nodes) {
    const local = localLocations.get(node.uuid);
    if (local?.source === "explicit") continue;

    const geo = getNodePublicIps(node).map((ip) => ipLocations.get(ip)).find(Boolean);
    if (!geo) continue;

    const code = geo.countryCode ?? local?.countryCode ?? resolveCountryCode(node.region);
    const country = code === "UN" && geo.lat <= -60 ? "AQ" : code;
    // Some providers supply only the country code, e.g. "HK". The region is already displayed.
    const isRegion = geo.city.trim().toUpperCase() === country ||
      (country === "AQ" && resolveCountryCode(geo.city) === "AQ");
    const city = isRegion ? "" : geo.city;
    const core = lang !== "en" && coreNames.get(cityKey(country, city));
    const cityLabel = core ? displayCity(core, lang) : regionalCityName(country, city, lang);
    result.set(node.uuid, makeLocation(node.uuid, geo.lat, geo.lng, country, cityLabel, "ip", geo.city));
  }
  return result;
}

