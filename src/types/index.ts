export type Language = 'ar' | 'fr' | 'en';

export type OrderStatus = 
  | 'new' 
  | 'under_confirmation' 
  | 'confirmed'
  | 'preparing' 
  | 'ready_to_ship'
  | 'shipped'
  | 'out_for_delivery' 
  | 'delivered' 
  | 'completed'
  | 'cancelled'
  | 'returned';

export interface MultilingualText {
  ar: string;
  fr: string;
  en: string;
}

export interface Review {
  id: string;
  authorName: string;
  rating: number; // 1-5
  comment: string;
  date: string;
  verifiedPurchase: boolean;
  customerId?: string;
}

export type SellerType = 'niapolor' | 'citizen' | 'store' | 'company' | 'distributor';
export type ProductCondition = 'new' | 'used';
export type ProductAvailabilityStatus = 'available' | 'out_of_stock' | 'needs_confirmation';
export type DeliveryBy = 'niapolor' | 'seller' | (string & {});

export interface Product {
  id: string;
  sku?: string;
  name: MultilingualText;
  description: MultilingualText;
  category: string;
  price: number; // in TND (Tunisian Dinar)
  originalPrice?: number;
  stock: number;
  companyId: string;
  companyName: string;
  governorate: string; // Tunisian governorate of origin or dispatch
  delegation?: string;
  images: string[];
  featured?: boolean;
  active: boolean;
  videoUrl?: string;
  deliveryTimeDays: number;
  freeDeliveryThreshold?: number;
  reviews: Review[];
  rating: number;
  reviewCount: number;
  specs?: { key: MultilingualText; value: MultilingualText }[];
  // Marketplace / Mediation schema fields (Phase 1)
  sellerType?: SellerType;
  sellerName?: string;
  sellerPhone?: string | null; // optional; resolved from NIAPOLOR store settings when empty or sellerType === 'niapolor'
  isPhonePublic?: boolean; // defaults to false; stripped from public storefront state unless true
  sellerGovernorate?: string;
  sellerAddress?: string; // private (stripped from public storefront state)
  isApprovedBySeller?: boolean;
  productCondition?: ProductCondition;
  isNegotiable?: boolean;
  availabilityStatus?: ProductAvailabilityStatus;
  needsConfirmation?: boolean;
  deliveryBy?: DeliveryBy;
  deliveryAvailable?: boolean;
  pickupAvailable?: boolean;
  deliveryCost?: number;
  deliveryTime?: string;
  // Multi-vendor seller portal workflow (backwards-compatible optional fields)
  sellerApprovalStatus?: 'approved' | 'pending_review' | 'rejected';
  sellerDeletionRequested?: boolean;
  sellerDeletionReason?: string;
  createdBySellerId?: string;
}

export interface CompanyLegalMetadata {
  legalForm?: string;
  rneNumber?: string;
  taxId?: string;
  agreementAccepted?: boolean;
  agreementVersion?: string;
  agreementAcceptedAt?: string;
}

export interface Company {
  id: string;
  name: string;
  logo: string;
  phone: string;
  email: string;
  address: string;
  governorate: string;
  delegation?: string;
  description: MultilingualText;
  website?: string;
  sellerType?: SellerType;
  isPhonePublic?: boolean;
  deliveryBy?: DeliveryBy;
  deliveryCost?: number;
  legalMetadata?: CompanyLegalMetadata;
}

export interface CustomerAddress {
  id: string;
  isDefault: boolean;
  fullName: string;
  phone: string;
  governorate: string; // One of the 24 Tunisian governorates
  delegation?: string; // Official Tunisian delegation belonging to the chosen governorate
  city?: string; // Legacy compatibility field (mirrored from delegation for new orders)
  postalCode?: string; // Optional legacy field (removed from buyer checkout UI)
  street: string; // Detailed address (neighborhood, street, house number or landmark)
  notes?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export type PaymentMethodType = 'cod' | 'bank_transfer' | 'poste_ccp' | 'online_payment' | 'konnect' | 'flouci';

export type PaymentStatus =
  | 'Pending Payment'
  | 'Awaiting Bank Transfer'
  | 'Payment Verification'
  | 'Paid'
  | 'Payment Failed'
  | 'Cancelled'
  | 'Refunded'
  | 'Cash on Delivery'
  | 'pending'
  | 'paid'
  | 'failed';

export interface TransferProof {
  referenceNumber: string;
  senderName: string;
  transferDate: string;
  receiptImageDataUrl?: string; // base64/data URL or URL
  notes?: string;
  submittedAt: string;
}

export interface PosteCcpTransferDetails {
  enabled: boolean;
  accountHolder: string;
  bankName: string;
  ibanOrRib: string;
  swiftCode?: string;
  instructions: MultilingualText;
  manualVerificationNotice: string;
}

export interface OrderItem {
  productId: string;
  sku?: string;
  productName: MultilingualText;
  productImage: string;
  companyId?: string;
  companyName?: string;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  discountApplied?: number;
}

export interface CouponRule {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  active: boolean;
  expiresAt?: string;
  minSubtotal?: number;
  maxDiscount?: number;
  description?: string;
}

export interface DelegationShippingOverride {
  enabled?: boolean;
  fee?: number | null;
  estimatedDelivery?: string;
}

export interface GovernorateShippingRule {
  governorateId: string;
  enabled: boolean;
  fee: number | null;
  useStandardFee?: boolean;
  estimatedDelivery: string;
  freeShippingThreshold?: number | null;
  delegationOverrides?: Record<string, DelegationShippingOverride>;
}

export interface InventoryAuditEntry {
  id: string;
  productId: string;
  sku?: string;
  productName?: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: 'checkout_deduct' | 'order_cancel_restore' | 'order_refund_restore' | 'admin_adjustment' | 'catalog_sync';
  orderId?: string;
  trackingNumber?: string;
  actor: string;
  timestamp: string;
}

export interface VendorSubOrder {
  subOrderId: string;
  masterOrderId: string;
  trackingNumber: string;
  vendorId: string;
  vendorName: string;
  items: OrderItem[];
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netVendorAmount: number;
  payoutStatus: 'pending' | 'eligible' | 'settled' | 'reversed';
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  trackingNumber: string; // e.g. ECH-TN-783921
  customerId?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
  shippingAddress: CustomerAddress;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  taxAmount?: number;
  shippingFee: number;
  totalAmount: number;
  platformCommissionTotal?: number;
  currency?: string;
  status: OrderStatus;
  paymentMethod: PaymentMethodType;
  paymentStatus: PaymentStatus;
  paymentReference?: string; // Unique reference per order e.g. ECH-CCP-XXXXXX / ECH-REF-XXXXXX
  transferProof?: TransferProof;
  transferDetails?: PosteCcpTransferDetails;
  subOrders?: VendorSubOrder[];
  transactionId?: string;
  refundReason?: string;
  cancelReason?: string;
  couponCode?: string;
  estimatedDelivery?: string;
  trackingToken?: string;
  trackingTokenHash?: string;
  stockDeducted?: boolean;
  stockRestored?: boolean;
  carrierName: string;
  createdAt: string;
  updatedAt: string;
  notes?: string;
  piiMasked?: boolean;
  legalConsent?: LegalConsentRecord;
  statusHistory: {
    status: OrderStatus;
    timestamp: string;
    note?: string;
  }[];
}

export interface BankTransferPublicConfig {
  enabled: boolean;
  accountHolder: string;
  bankName: string;
  ibanOrRib: string;
  swiftCode?: string;
  instructions: MultilingualText;
  integrityVerified?: boolean;
  lockedByEnv?: boolean;
  tamperDetected?: boolean;
  ibanFingerprint?: string;
}

export interface PosteCcpPublicConfig {
  enabled: boolean;
  instructions: MultilingualText;
  integrityVerified?: boolean;
  tamperDetected?: boolean;
}

export interface OnlineGatewayPublicConfig {
  enabled: boolean;
  provider: 'konnect' | 'flouci' | 'stripe_custom';
  mode: 'sandbox' | 'live';
  hasApiKey: boolean;
  hasWalletId: boolean;
  hasWebhookSecret: boolean;
  apiKeyMasked?: string;
  walletIdMasked?: string;
  readyForLive: boolean;
  lastConnectionCheck?: {
    checkedAt: string;
    ok: boolean;
    message: string;
  };
  webhookPath?: string;
}

export interface PaymentSystemPublicConfig {
  currency: 'TND' | 'EUR' | 'USD';
  commissionRatePercent: number;
  taxRatePercent: number;
  standardShippingFee?: number | null;
  freeShippingThreshold?: number | null;
  shippingRules?: Record<string, GovernorateShippingRule>;
  coupons?: CouponRule[];
  methods: {
    cod: { enabled: boolean };
    bank_transfer: BankTransferPublicConfig;
    poste_ccp: PosteCcpPublicConfig;
    online_payment: OnlineGatewayPublicConfig;
  };
  updatedAt: string;
}

export interface PaymentTransaction {
  id: string;
  orderId: string;
  trackingNumber: string;
  paymentReference: string;
  customerName: string;
  customerPhone: string;
  method: 'cod' | 'bank_transfer' | 'poste_ccp' | 'online_payment';
  provider?: string;
  externalPaymentId?: string;
  amount: number;
  currency: string;
  taxAmount: number;
  commissionTotal: number;
  status: PaymentStatus;
  transferProof?: TransferProof;
  failureReason?: string;
  refundAmount?: number;
  refundReason?: string;
  verifiedByAdmin?: string;
  verifiedAt?: string;
  fundsVerifiedNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VendorLedgerEntry {
  id: string;
  vendorId: string;
  vendorName: string;
  orderId: string;
  subOrderId: string;
  trackingNumber: string;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  paymentStatus: PaymentStatus;
  payoutStatus: 'pending' | 'eligible' | 'settled' | 'reversed';
  settledAt?: string;
  settlementNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRequest {
  id: string;
  orderId: string;
  trackingNumber: string;
  transactionId?: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  reason: string;
  status: 'requested' | 'approved' | 'rejected' | 'processed';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTransaction {
  id: string;
  supportReference: string;
  supporterName: string;
  supporterEmail?: string;
  supporterPhone?: string;
  note?: string;
  amount: number;
  currency: string;
  method: 'cod' | 'bank_transfer' | 'poste_ccp' | 'online_payment';
  provider?: string;
  externalPaymentId?: string;
  status: PaymentStatus;
  transferProof?: TransferProof;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialActivityLog {
  id: string;
  action: string;
  actor: 'system' | 'admin' | 'customer' | 'webhook' | 'vendor';
  targetId?: string;
  details: string;
  amount?: number;
  timestamp: string;
}

export interface LegalConsentRecord {
  termsAccepted: boolean;
  privacyAccepted: boolean;
  returnsAccepted?: boolean;
  partnerAgreementAccepted?: boolean;
  termsVersion: string;
  privacyVersion: string;
  acceptedAt: string;
  language: Language;
  source:
    | 'customer_registration'
    | 'checkout_order'
    | 'seller_onboarding'
    | 'cookie_preferences'
    | 'privacy_request';
}

export interface LegalConsentAuditEntry {
  id: string;
  source:
    | 'customer_registration'
    | 'checkout_order'
    | 'seller_onboarding'
    | 'cookie_preferences'
    | 'privacy_request';
  actorType: 'customer' | 'guest' | 'admin' | 'visitor';
  actorId?: string;
  actorLabel?: string;
  trackingNumber?: string;
  termsAccepted: boolean;
  privacyAccepted: boolean;
  returnsAccepted?: boolean;
  partnerAgreementAccepted?: boolean;
  cookieConsentChoice?: 'essential_only' | 'all_preferences';
  requestType?: 'rectification' | 'erasure' | 'opposition' | 'access_export';
  requestDetails?: string;
  requestStatus?: 'recorded' | 'reviewed' | 'completed';
  termsVersion: string;
  privacyVersion: string;
  language: Language;
  ipMasked?: string;
  acceptedAt: string;
}

export interface LegalProfileSettings {
  legalForm: string;
  rneNumber: string;
  taxId: string;
  shareCapital: string;
  publicationDirector: string;
  dpoEmail: string;
  dpoPhone: string;
  hostingProvider: string;
  hostingAddress: string;
  policyVersion: string;
  effectiveDate: string;
  retractionDays: number;
  mediationContact: string;
  customLegalNotice?: MultilingualText;
}

export interface CustomerUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  addresses: CustomerAddress[];
  wishlist: string[]; // Product IDs
  legalConsent?: LegalConsentRecord;
}

export interface ContactInquiry {
  id: string;
  senderName: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  createdAt: string;
  read: boolean;
  reply?: string;
  repliedAt?: string;
}

export interface ChatSuggestedProduct {
  id: string;
  name: string;
  price: number;
  image?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'customer' | 'owner';
  text: string;
  timestamp: string;
  source?: 'auto' | 'owner' | 'customer';
  suggestedProducts?: ChatSuggestedProduct[];
  actionView?: string;
}

export interface CustomChatRule {
  id: string;
  keyword: string;
  replyAr: string;
  replyFr: string;
  replyEn: string;
}

export interface SupportChatConfig {
  autoReplyEnabled: boolean;
  welcomeMessage: MultilingualText;
  fallbackMessage: MultilingualText;
  customRules: CustomChatRule[];
  updatedAt: string;
}

export interface SupportChatThread {
  sessionId: string;
  customerLabel: string;
  language: Language;
  messages: ChatMessage[];
  unreadByOwner: number;
  lastMessageAt: string;
  createdAt: string;
}

export interface OwnerSettings {
  ownerName: string;
  primaryPhone: string; // Locked for display: +21621511162
  secondaryPhone: string; // Editable for contact
  contactEmail: string;
  loginEmail: string; // Locked: abdelkaderbahri570@gmail.com
  photoUrl: string;
  bio: MultilingualText;
}

export type HomepageSectionType =
  | 'shop_by_category'
  | 'featured_products'
  | 'best_sellers'
  | 'trending_now'
  | 'recommended_for_you'
  | 'new_arrivals'
  | 'exclusive_deals'
  | 'flash_deals'
  | 'limited_time_offers'
  | 'top_picks'
  | 'special_collections'
  | 'recently_viewed'
  | 'you_may_also_like'
  | 'frequently_bought_together'
  | 'back_in_stock'
  | 'price_drops'
  | 'custom_collection';

export type HomepageSectionLayout =
  | 'category_strip'
  | 'carousel'
  | 'ranked_grid'
  | 'compact_carousel'
  | 'product_grid';

export type HomepageSectionViewAllRoute =
  | 'none'
  | 'categories'
  | 'exclusive-offers'
  | 'best-sellers'
  | 'suggested'
  | 'catalog';

export type HomepageSectionSortBy =
  | 'default'
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'rating_desc'
  | 'discount_desc'
  | 'stock_asc'
  | 'stock_desc'
  | 'delivery_asc'
  | 'manual_order';

export interface HomepageSectionConfig {
  id: string;
  type: HomepageSectionType;
  templateId?: string;
  title: MultilingualText;
  subtitle?: MultilingualText;
  enabled: boolean;
  visible: boolean;
  order: number;
  layout: HomepageSectionLayout;
  maxItems: number;
  selectionMode: 'auto' | 'manual';
  sortBy?: HomepageSectionSortBy;
  productIds?: string[];
  categoryIds?: string[];
  companyIds?: string[];
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  maxStock?: number;
  maxDeliveryDays?: number;
  onlyDiscounted?: boolean;
  onlyInStock?: boolean;
  onlyFeatured?: boolean;
  viewAllRoute?: HomepageSectionViewAllRoute;
  badgeText?: MultilingualText;
  updatedAt?: string;
}

export type StoreStatusMode = 'open' | 'closed' | 'maintenance';

export interface NavigationItemConfig {
  id: string;
  route: string;
  labels: MultilingualText;
  enabled: boolean;
  order: number;
}

export interface SiteAppearanceSettings {
  defaultTheme?: 'dark' | 'light';
  accentColor?: string;
  showHero?: boolean;
  showPromoBanners?: boolean;
  showFullCatalog?: boolean;
  showTrustStrip?: boolean;
  showMobileBottomNav?: boolean;
  compactSpacing?: boolean;
}

export interface SiteNavigationSettings {
  headerItems?: NavigationItemConfig[];
  footerItems?: NavigationItemConfig[];
}

export interface ProductDisplaySettings {
  showStockStatus?: boolean;
  showLowStockCount?: boolean;
  lowStockThreshold?: number;
  showDiscountBadge?: boolean;
  showFeaturedBadge?: boolean;
  showCompanyName?: boolean;
  showRatings?: boolean;
  showQuickAdd?: boolean;
  defaultSort?: 'default' | 'newest' | 'price_asc' | 'price_desc' | 'rating' | 'featured';
  newArrivalDays?: number;
  hideOutOfStock?: boolean;
}

export interface CustomerExperienceSettings {
  enableWishlist?: boolean;
  enableRecentlyViewed?: boolean;
  enableRelatedProducts?: boolean;
  relatedProductsLimit?: number;
  enableSupportChat?: boolean;
}

export interface SiteSeoSettings {
  homeTitle?: MultilingualText;
  homeDescription?: MultilingualText;
  ogTitle?: MultilingualText;
  ogDescription?: MultilingualText;
  ogImageUrl?: string;
}

export interface SiteConfigRevision {
  version: number;
  savedAt: string;
  note?: string;
  homepageSections?: HomepageSectionConfig[];
  storeStatus?: StoreStatusMode;
  showAnnouncement?: boolean;
  announcementText?: MultilingualText;
  defaultLanguage?: Language;
  supportedLanguages?: Language[];
  appearance?: SiteAppearanceSettings;
  navigation?: SiteNavigationSettings;
  productDisplay?: ProductDisplaySettings;
  customerExperience?: CustomerExperienceSettings;
  seo?: SiteSeoSettings;
}

export interface SiteSettings {
  storeName: string;
  logoUrl?: string;
  slogan: MultilingualText;
  description: MultilingualText;
  officialEmail: string;
  address: string;
  addressMultilingual?: MultilingualText;
  governorate: string;
  supportPhone: string;
  whatsappPhone: string; // e.g. 21621511162
  facebookUrl: string;
  instagramUrl: string;
  tiktokUrl: string;
  workingHours: MultilingualText;
  standardShippingFee: number; // e.g. 7.000 TND
  freeShippingThreshold: number; // e.g. 150.000 TND
  enableCOD: boolean;
  enableBankTransfer?: boolean;
  enableKonnect: boolean;
  enableFlouci: boolean;
  announcementText: MultilingualText;
  showAnnouncement: boolean;
  storeStatus?: StoreStatusMode;
  maintenanceMessage?: MultilingualText;
  defaultLanguage?: Language;
  supportedLanguages?: Language[];
  appearance?: SiteAppearanceSettings;
  navigation?: SiteNavigationSettings;
  productDisplay?: ProductDisplaySettings;
  customerExperience?: CustomerExperienceSettings;
  seo?: SiteSeoSettings;
  configVersion?: number;
  configHistory?: SiteConfigRevision[];
  legalEntityName?: string;
  commercialRegisterId?: string;
  returnWindowDays?: number;
  deliveryTimeEstimate?: MultilingualText;
  legalProfile?: LegalProfileSettings;
}

export interface CategoryItem {
  id: string;
  label: string;
  labels?: MultilingualText;
  icon?: string;
  desc?: string;
  descriptions?: MultilingualText;
  imageUrl?: string;
  parentId?: string;
  order?: number;
  visible?: boolean;
}

export interface PromoBanner {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  active: boolean;
  link?: string;
  bgGradient?: string;
}

// ==========================================
// Multi-Vendor Seller Portal & RBAC Types
// ==========================================

export type SellerAccountStatus = 'active' | 'suspended';

export interface SellerPermissions {
  canAddProducts: boolean;
  canEditProducts: boolean;
  canDeleteProducts: boolean; // request deletion / hide product
  canUpdateOrderStatus: boolean;
  requiresProductApproval: boolean;
}

export interface SellerAccountPublic {
  id: string;
  vendorId: string; // Linked 1:1 with Company.id
  storeName: string;
  ownerName: string;
  email: string;
  phone: string;
  governorate: string;
  address?: string;
  logo?: string;
  status: SellerAccountStatus;
  permissions: SellerPermissions;
  commissionRateOverride?: number | null;
  mustChangePassword?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VendorSettlementRecord {
  id: string;
  settlementNumber: string;
  vendorId: string;
  vendorName: string;
  amount: number;
  currency: string;
  ledgerIds: string[];
  ordersCount: number;
  note?: string;
  settledBy: string;
  settledAt: string;
}

export interface SellerActivityEntry {
  id: string;
  vendorId: string;
  sellerId: string;
  action: string;
  details: string;
  targetId?: string;
  timestamp: string;
}

export interface SellerScopedOrder {
  id: string;
  trackingNumber: string;
  subOrderId: string;
  createdAt: string;
  updatedAt: string;
  status: OrderStatus;
  paymentMethod: PaymentMethodType;
  paymentStatus: PaymentStatus;
  carrierName: string;
  estimatedDelivery?: string;
  customerName: string;
  customerPhone: string;
  shippingAddress: CustomerAddress;
  sellerItems: OrderItem[];
  sellerGrossTotal: number;
  commissionRate: number;
  commissionAmount: number;
  netVendorAmount: number;
  payoutStatus: 'pending' | 'eligible' | 'settled' | 'reversed';
  orderTotalAmount: number;
  isMultiVendorOrder: boolean;
  notes?: string;
  statusHistory: {
    status: OrderStatus;
    timestamp: string;
    note?: string;
  }[];
}

export interface SellerTopProductStat {
  productId: string;
  productName: MultilingualText;
  productImage: string;
  unitsSold: number;
  grossRevenue: number;
  currentStock: number;
  price: number;
  active: boolean;
}

export interface SellerDashboardResponse {
  seller: SellerAccountPublic;
  company: Company | null;
  currency: string;
  commissionRatePercent: number;
  salesStats: {
    dailySales: number;
    weeklySales: number;
    monthlySales: number;
    grossProductsSold: number;
    totalCommissionDeducted: number;
    netSellerEarnings: number;
    pendingBalance: number;
    eligibleBalance: number;
    settledBalance: number;
    reversedBalance: number;
  };
  orderCounts: {
    total: number;
    new: number;
    inProgress: number;
    completed: number;
    cancelledOrReturned: number;
  };
  topProducts: SellerTopProductStat[];
  recentOrders: SellerScopedOrder[];
  recentActivities: SellerActivityEntry[];
}

export interface SellerFinancialsResponse {
  vendorId: string;
  storeName: string;
  currency: string;
  commissionRatePercent: number;
  grossTotal: number;
  commissionTotal: number;
  netPending: number;
  netEligible: number;
  netSettled: number;
  netReversed: number;
  ledgerEntries: VendorLedgerEntry[];
  settlements: VendorSettlementRecord[];
}

// ==========================================
// Anti-Counterfeit Cryptographic Invoice System
// ==========================================

export type InvoiceDocumentKind =
  | 'proforma_order'
  | 'confirmed_invoice'
  | 'delivery_in_progress'
  | 'final_receipt'
  | 'cancellation_notice';

export type InvoiceTrustLevel =
  | 'external_kms'
  | 'server_env_ed25519'
  | 'ephemeral_preview';

export type InvoiceVerificationStatus =
  | 'authentic'
  | 'cancelled'
  | 'superseded'
  | 'tampered'
  | 'forged'
  | 'not_found';

export interface SignedInvoiceItem {
  productId: string;
  sku?: string;
  productName: MultilingualText;
  companyId?: string;
  companyName?: string;
  unitPriceMillimes: number;
  quantity: number;
  totalPriceMillimes: number;
  unitPrice: number;
  totalPrice: number;
}

export interface SignedInvoicePayload {
  schemaVersion: '1.0';
  invoiceNumber: string;
  serialNumber: string;
  version: number;
  previousVersionHash: string | null;
  orderId: string;
  trackingNumber: string;
  paymentReference?: string;
  issuedAt: string;
  documentKind: InvoiceDocumentKind;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethodType;
  isPaid: boolean;
  amountDueMillimes: number;
  amountDue: number;
  currency: string;
  subtotalMillimes: number;
  discountMillimes: number;
  taxAmountMillimes: number;
  shippingFeeMillimes: number;
  totalAmountMillimes: number;
  subtotal: number;
  discount: number;
  taxAmount: number;
  shippingFee: number;
  totalAmount: number;
  couponCode?: string;
  carrierName: string;
  sellerEntities: Array<{
    vendorId: string;
    vendorName: string;
  }>;
  customerBindingHash: string;
  items: SignedInvoiceItem[];
  issuerMeta: {
    platformName: 'NIAPOLOR';
    domain: string;
    legalEntity?: string;
    rneNumber?: string;
    taxId?: string;
  };
}

export interface SignedInvoiceRecord {
  id: string;
  invoiceNumber: string;
  serialNumber: string;
  orderId: string;
  trackingNumber: string;
  version: number;
  previousVersionHash: string | null;
  payload: SignedInvoicePayload;
  payloadHash: string;
  signatureAlgorithm: 'Ed25519';
  signature: string;
  keyId: string;
  publicKeyFingerprint: string;
  trustLevel: InvoiceTrustLevel;
  signerModeLabel: string;
  supersededByInvoiceNumber?: string;
  supersededAt?: string;
  isActive: boolean;
  reason: string;
  actor: string;
}

export interface AuthorizedInvoiceBundle {
  activeInvoice: SignedInvoiceRecord;
  versions: SignedInvoiceRecord[];
  customerDisplay: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    governorate: string;
    delegation?: string;
    street: string;
    piiMasked?: boolean;
  };
  verificationUrlPath: string;
  auditEvents: InvoiceAuditEvent[];
}

export interface InvoiceAuditEvent {
  id: string;
  timestamp: string;
  action:
    | 'ISSUED'
    | 'VERSION_CHAINED'
    | 'VOIDED'
    | 'VERIFIED_PUBLIC'
    | 'VERIFY_TAMPER_DETECTED'
    | 'VERIFY_FORGED_DETECTED'
    | 'DUPLICATE_REJECTED';
  invoiceNumber: string;
  serialNumber: string;
  orderId: string;
  trackingNumber: string;
  actor: string;
  details: string;
}

export interface InvoiceSignaturePublicInfo {
  keyId: string;
  algorithm: 'Ed25519';
  publicKeyPem: string;
  publicKeyFingerprint: string;
  trustLevel: InvoiceTrustLevel;
  externalVerifierUrl?: string;
  keyCustodyNotice: MultilingualText;
}

export interface InvoiceVerificationResult {
  ok: boolean;
  status: InvoiceVerificationStatus;
  checkedAt: string;
  queryRef: string;
  invoiceNumber?: string;
  serialNumber?: string;
  trackingNumber?: string;
  issuedAt?: string;
  version?: number;
  totalVersionsForOrder?: number;
  supersededByInvoiceNumber?: string;
  documentKind?: InvoiceDocumentKind;
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethodType;
  isPaid?: boolean;
  amountDue?: number;
  currency?: string;
  subtotal?: number;
  discount?: number;
  taxAmount?: number;
  shippingFee?: number;
  totalAmount?: number;
  signatureAlgorithm?: 'Ed25519';
  keyId?: string;
  publicKeyFingerprint?: string;
  trustLevel?: InvoiceTrustLevel;
  payloadHashPrefix?: string;
  signaturePrefix?: string;
  previousVersionHashPrefix?: string | null;
  checks: {
    recordFound: boolean;
    digestMatches: boolean;
    ed25519SignatureValid: boolean;
    keyTrusted: boolean;
    hashChainValid: boolean;
    orderParityValid: boolean;
    qrDigestMatches: boolean;
    printedAmountMatches: boolean | null;
    printedSerialMatches: boolean | null;
  };
  reasons: string[];
  publicSecurityInfo: InvoiceSignaturePublicInfo;
  versionHistory: Array<{
    invoiceNumber: string;
    serialNumber: string;
    version: number;
    documentKind: InvoiceDocumentKind;
    issuedAt: string;
    totalAmount: number;
    currency: string;
    payloadHashPrefix: string;
    isActive: boolean;
  }>;
}

