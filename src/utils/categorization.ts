import { Device, GlobalSettings, CustomCategoryRule, CustomerSubcategory, Language } from '../types';
import { getTranslation } from '../i18n';

export const CUSTOMER_SUBCATEGORY_ORDER: CustomerSubcategory[] = [
  'residential',
  'campus',
  'leased_line',
  'wireless',
  'other',
];

const VALID_CUSTOMER_SUBCATEGORIES = new Set<CustomerSubcategory>(CUSTOMER_SUBCATEGORY_ORDER);

export function categorizeCustomerSubcategory(
  device: Pick<Device, 'name' | 'ip' | 'customerSubcategory'>
): CustomerSubcategory {
  // 1. Strict manual override priority
  if (device?.customerSubcategory && VALID_CUSTOMER_SUBCATEGORIES.has(device.customerSubcategory)) {
    return device.customerSubcategory;
  }

  const name = String(device?.name || '');

  // 2. Service tag & keyword auto-detection
  if (/(?:^|[\s_\-[(/])ll(?=$|[\s_\-\])/,;:])|\bleased[\s_-]*line\b/i.test(name)) {
    return 'leased_line';
  }
  if (/(?:^|[\s_\-[(/])rc(?=$|[\s_\-\])/,;:])|\bradio[\s_-]*line\b|\bwireless\b/i.test(name)) {
    return 'wireless';
  }
  if (/(?:^|[\s_\-[(/])sti(?=$|[\s_\-\])/,;:])|studnet|campus|hostel|общежит|гуртожит/i.test(name)) {
    return 'campus';
  }
  if (/(?:^|[\s_\-[(/])hi(?=$|[\s_\-\])/,;:])|homenet|residential/i.test(name)) {
    return 'residential';
  }

  return 'other';
}

export function getCustomerSubcategoryLabel(
  subKey: CustomerSubcategory,
  language: Language
): string {
  const t = getTranslation(language);
  switch (subKey) {
    case 'residential': return t.catCustResidential || 'Residential';
    case 'campus': return t.catCustCampus || 'Campus';
    case 'leased_line': return t.catCustLeasedLine || 'Leased Line';
    case 'wireless': return t.catCustWireless || 'Wireless';
    case 'other':
    default:
      return t.catCustOther || 'Other';
  }
}

export interface CustomerSubcategoryGroup {
  key: CustomerSubcategory;
  label: string;
  devices: Device[];
}

export function groupCustomerDevicesBySubcategory(
  devices: Device[],
  language: Language
): CustomerSubcategoryGroup[] {
  const buckets: Record<CustomerSubcategory, Device[]> = {
    residential: [],
    campus: [],
    leased_line: [],
    wireless: [],
    other: [],
  };

  for (const dev of devices) {
    const subKey = categorizeCustomerSubcategory(dev);
    buckets[subKey].push(dev);
  }

  const result: CustomerSubcategoryGroup[] = [
    { key: 'residential', label: getCustomerSubcategoryLabel('residential', language), devices: buckets.residential },
    { key: 'campus', label: getCustomerSubcategoryLabel('campus', language), devices: buckets.campus },
    { key: 'leased_line', label: getCustomerSubcategoryLabel('leased_line', language), devices: buckets.leased_line },
    { key: 'wireless', label: getCustomerSubcategoryLabel('wireless', language), devices: buckets.wireless },
  ];

  if (buckets.other.length > 0) {
    result.push({
      key: 'other',
      label: getCustomerSubcategoryLabel('other', language),
      devices: buckets.other,
    });
  }

  return result;
}

export type BuiltInDeviceCategory = 
  | 'gpon'
  | 'gpon_optic'
  | 'semi_management'
  | 'management_switches'
  | 'nomanagement_switches'
  | 'radio_bases'
  | 'radio_customers'
  | 'hotspots'
  | 'access_servers'
  | 'ups'
  | 'other'
  | 'customers';

export type DeviceCategoryKey = BuiltInDeviceCategory | string;

export interface CategoryGroup {
  key: DeviceCategoryKey;
  label: string;
  devices: Device[];
}

export function categorizeDevice(device: Device, settings?: GlobalSettings | null): DeviceCategoryKey {
  if (!device || !device.name) return 'other';
  const name = String(device.name || '').toLowerCase();
  const ip = device.ip || '';
  const type = device.type;

  // 0. UPS & GPON Passive Optic Catalog Devices (strictly separate)
  if (type === 'ups') {
    return 'ups';
  }
  if (type === 'gpon_optic' || device.manualCategory === 'gpon_optic') {
    return 'gpon_optic';
  }

  // 0b. Manual Category Override (Higher priority than regex, never assigns to UPS)
  if (device.manualCategory && device.manualCategory !== 'auto' && device.manualCategory !== 'ups') {
    return device.manualCategory;
  }

  // 1. Unmanaged (Nomanagement) Switches
  if (
    type === 'unmanaged_switch' ||
    name.startsWith('ns ') ||
    name.includes('nomanagement') ||
    !ip
  ) {
    return 'nomanagement_switches';
  }

  const semiPattern = settings?.categoryRegexes?.semiManagementSwitches || '^dir100|^dgs1100-08';
  const gponPattern = settings?.categoryRegexes?.gpon || '^BDCOM|^C-DATA|^cdata';
  const mgmtPattern = settings?.categoryRegexes?.managementSwitches || 'des-|dgs-|dlink|ubiquiti-es|zte-|cat-';
  const radioCustomersPattern =
    settings?.categoryRegexes?.radioCustomers ||
    '(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)';
  const radioBasesPattern = settings?.categoryRegexes?.radioBases || 'ubiquiti-|ubiquity-';
  const hotspotPattern = settings?.categoryRegexes?.hotspots || 'hotspot|hot-spot';
  const accessServerPattern = settings?.categoryRegexes?.accessServers || '^bras-\\d+';
  const accessServerIpPrefix = settings?.categoryRegexes?.accessServerIps || '192.0.2.';

  // 2. Managed Switches FIRST (so ubiquiti-es is always classified as Managed Switches, never Radio)
  try {
    const mgmtRegex = new RegExp(mgmtPattern, 'i');
    if (mgmtRegex.test(name)) {
      return 'management_switches';
    }
  } catch {
    if (/des-|dgs-|dlink|ubiquiti-es|zte-|cat-/i.test(name)) return 'management_switches';
  }

  // 3. Radio (customers) BEFORE Radio (bases)
  if (radioCustomersPattern.trim()) {
    try {
      const radioCustRegex = new RegExp(radioCustomersPattern, 'i');
      if (radioCustRegex.test(name)) {
        return 'radio_customers';
      }
    } catch {
      if (/(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)/i.test(name)) {
        return 'radio_customers';
      }
    }
  }

  // 4. Radio (bases)
  if (radioBasesPattern.trim()) {
    try {
      const radioBasesRegex = new RegExp(radioBasesPattern, 'i');
      if (radioBasesRegex.test(name)) {
        return 'radio_bases';
      }
    } catch {
      if (/ubiquiti-|ubiquity-/i.test(name)) return 'radio_bases';
    }
  }

  // 5. Semi-Management Switches
  try {
    const semiRegex = new RegExp(semiPattern, 'i');
    if (semiRegex.test(name)) {
      return 'semi_management';
    }
  } catch {
    if (/^dir100|^dgs1100-08/i.test(name)) return 'semi_management';
  }

  // 6. GPON Equipment
  try {
    const gponRegex = new RegExp(gponPattern, 'i');
    if (gponRegex.test(name)) {
      return 'gpon';
    }
  } catch {
    if (/^BDCOM|^C-DATA|^cdata/i.test(name)) return 'gpon';
  }

  // 7. Check Custom User Categories
  const customCategories = settings?.categoryRegexes?.customCategories || [];
  for (const custom of customCategories) {
    if (custom.regex) {
      try {
        const customRegex = new RegExp(custom.regex, 'i');
        if (customRegex.test(name)) {
          return custom.id;
        }
      } catch (err) {
        // ignore invalid regex
      }
    }
  }

  // 6. Check Hotspots
  try {
    const hotspotRegex = new RegExp(hotspotPattern, 'i');
    if (hotspotRegex.test(name)) {
      return 'hotspots';
    }
  } catch {
    if (/hotspot|hot-spot/i.test(name)) return 'hotspots';
  }

  // 7. Check Access Servers
  try {
    const accessRegex = new RegExp(accessServerPattern, 'i');
    if (accessRegex.test(name) || (accessServerIpPrefix && ip.startsWith(accessServerIpPrefix))) {
      return 'access_servers';
    }
  } catch {
    if (/^bras-\d+/i.test(name) || (accessServerIpPrefix && ip.startsWith(accessServerIpPrefix))) {
      return 'access_servers';
    }
  }

  // 8. Check Customers (ONLY explicit manual type === 'client' or explicitly configured regex)
  if (type === 'client') {
    return 'customers';
  }
  const customersPattern = settings?.categoryRegexes?.customers?.trim();
  if (customersPattern) {
    try {
      const custRegex = new RegExp(customersPattern, 'i');
      if (custRegex.test(name)) {
        return 'customers';
      }
    } catch {
      // ignore invalid regex
    }
  }

  // 9. Default: Other Equipment
  return 'other';
}

export function getCategoryLabel(
  key: string,
  language: Language,
  settings?: GlobalSettings | null
): string {
  const t = getTranslation(language);
  if (key === 'gpon') return t.catGpon;
  if (key === 'semi_management') return t.catSemiManagementSwitches;
  if (key === 'management_switches') return t.catManagementSwitches;
  if (key === 'nomanagement_switches') return t.catNomanagementSwitches;
  if (key === 'radio_bases') return t.catRadioBases || 'Radio (bases)';
  if (key === 'radio_customers') return t.catRadioCustomers || 'Radio (customers)';
  if (key === 'hotspots') return t.catHotspots;
  if (key === 'access_servers') return t.catAccessServers;
  if (key === 'ups') return t.catUps || 'UPS';
  if (key === 'gpon_optic') return t.catGponOptic || 'GPON / Passive Optic';
  if (key === 'customers') return t.catCustomers;
  if (key === 'other') return t.catOther;

  const custom = settings?.categoryRegexes?.customCategories?.find(c => c.id === key);
  if (custom) {
    if (language === 'UA') return custom.labelUA || custom.labelEN;
    if (language === 'RU') return custom.labelRU || custom.labelEN || custom.labelUA;
    return custom.labelEN || custom.labelUA;
  }

  return key;
}

export function groupDevicesByCategory(
  devices: Device[] = [],
  language: Language,
  settings?: GlobalSettings | null
): CategoryGroup[] {
  if (!Array.isArray(devices)) return [];

  const categoryMap: Record<string, Device[]> = {
    gpon: [],
    semi_management: [],
    management_switches: [],
    nomanagement_switches: [],
    radio_bases: [],
    radio_customers: [],
    hotspots: [],
    access_servers: [],
    ups: [],
    gpon_optic: []
  };

  const customCategories = settings?.categoryRegexes?.customCategories || [];
  customCategories.forEach(custom => {
    categoryMap[custom.id] = [];
  });

  categoryMap['other'] = [];
  categoryMap['customers'] = [];

  devices.forEach((dev) => {
    const catKey = categorizeDevice(dev, settings);
    if (!categoryMap[catKey]) {
      categoryMap[catKey] = [];
    }
    categoryMap[catKey].push(dev);
  });

  const middleKeys = [
    'gpon',
    'semi_management',
    'management_switches',
    'nomanagement_switches',
    'radio_bases',
    'radio_customers',
    'hotspots',
    'access_servers',
    ...customCategories.map(c => c.id),
    'customers'
  ];

  const middleGroups: CategoryGroup[] = middleKeys.map(key => ({
    key,
    label: getCategoryLabel(key, language, settings),
    devices: categoryMap[key] || []
  }));

  const savedOrder = settings?.deviceCategoryOrder;
  const localeMap: Record<Language, string> = { UA: 'uk', EN: 'en', RU: 'ru', PL: 'pl', ES: 'es', DE: 'de' };
  const locale = localeMap[language] || 'en';
  if (Array.isArray(savedOrder) && savedOrder.length > 0) {
    const orderIndex = new Map<string, number>();
    savedOrder.forEach((k, idx) => orderIndex.set(k, idx));
    middleGroups.sort((a, b) => {
      const idxA = orderIndex.get(a.key);
      const idxB = orderIndex.get(b.key);
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return a.label.localeCompare(b.label, locale);
    });
  } else {
    middleGroups.sort((a, b) => a.label.localeCompare(b.label, locale));
  }

  // Pin UPS at the very top, GPON / Passive Optic directly beneath UPS, and Other Equipment at the very bottom
  const upsGroup: CategoryGroup = {
    key: 'ups',
    label: getCategoryLabel('ups', language, settings),
    devices: categoryMap['ups'] || []
  };

  const gponOpticGroup: CategoryGroup = {
    key: 'gpon_optic',
    label: getCategoryLabel('gpon_optic', language, settings),
    devices: categoryMap['gpon_optic'] || []
  };

  const otherGroup: CategoryGroup = {
    key: 'other',
    label: getCategoryLabel('other', language, settings),
    devices: categoryMap['other'] || []
  };

  return [upsGroup, gponOpticGroup, ...middleGroups, otherGroup];
}
