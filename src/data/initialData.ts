import { Product, Company, Order, OwnerSettings, SiteSettings } from '../types';

/**
 * Empty structural defaults only — NO hardcoded mock products, companies, orders,
 * or demo store copy. All live storefront data MUST be fetched from the API / Firestore.
 */
export const INITIAL_COMPANIES: Company[] = [];

export const INITIAL_PRODUCTS: Product[] = [];

export const INITIAL_ORDERS: Order[] = [];

export const INITIAL_OWNER_SETTINGS: OwnerSettings = {
  ownerName: '',
  primaryPhone: '',
  secondaryPhone: '',
  contactEmail: '',
  loginEmail: '',
  photoUrl: '/assets/images/niapolor-badge.webp',
  bio: {
    ar: '',
    fr: '',
    en: '',
  },
};

export const INITIAL_SITE_SETTINGS: SiteSettings = {
  storeName: 'NIAPOLOR',
  slogan: {
    ar: '',
    fr: '',
    en: '',
  },
  description: {
    ar: '',
    fr: '',
    en: '',
  },
  officialEmail: '',
  address: '',
  addressMultilingual: {
    ar: '',
    fr: '',
    en: '',
  },
  governorate: '',
  supportPhone: '',
  whatsappPhone: '',
  facebookUrl: '',
  instagramUrl: '',
  tiktokUrl: '',
  workingHours: {
    ar: '',
    fr: '',
    en: '',
  },
  standardShippingFee: 0,
  freeShippingThreshold: 0,
  enableCOD: true,
  enableKonnect: false,
  enableFlouci: false,
  announcementText: {
    ar: '',
    fr: '',
    en: '',
  },
  showAnnouncement: false,
  legalEntityName: '',
  commercialRegisterId: '',
  returnWindowDays: 7,
  deliveryTimeEstimate: {
    ar: '',
    fr: '',
    en: '',
  },
  legalProfile: {
    legalForm: '',
    rneNumber: '',
    taxId: '',
    shareCapital: '',
    publicationDirector: '',
    dpoEmail: '',
    dpoPhone: '',
    hostingProvider: '',
    hostingAddress: '',
    policyVersion: '',
    effectiveDate: '',
    retractionDays: 10,
    mediationContact: '',
    customLegalNotice: {
      ar: '',
      fr: '',
      en: '',
    },
  },
};
