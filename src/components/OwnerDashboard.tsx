import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  ShieldCheck, 
  Lock, 
  Unlock, 
  LogOut, 
  LayoutDashboard, 
  Package, 
  Building2, 
  ShoppingBag, 
  Settings, 
  Plus, 
  Edit, 
  Trash2, 
  Eye, 
  EyeOff, 
  Download, 
  Search, 
  Phone, 
  Mail, 
  CheckCircle2, 
  AlertTriangle,
  ArrowUpRight,
  TrendingUp,
  Clock,
  Save,
  KeyRound,
  Sparkles,
  X,
  ChevronLeft,
  MapPin,
  Tag,
  Smartphone,
  RefreshCw,
  FileText,
  Percent,
  Check,
  Globe,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  CreditCard,
  BellRing,
  Database,
  Scale,
  ArrowUp,
  ArrowDown,
  FolderTree,
  Layers,
  Settings2,
} from 'lucide-react';
import {
  Product,
  Company,
  Order,
  OrderStatus,
  CategoryItem,
  PromoBanner,
  SiteSettings,
  LegalConsentAuditEntry,
  SellerType,
  ProductCondition,
  ProductAvailabilityStatus,
  ProductInventoryLocation,
  DeliveryHandledBy,
  PrivateSellerInfo,
} from '../types';
import { INITIAL_SITE_SETTINGS } from '../data/initialData';
import {
  getCategoryDescendantIds,
  mergeMissingMarketplaceCategories,
  resolveCategoryLabel,
  sortCategories,
} from '../data/marketplaceCategories';
import { PaymentManagementTab } from './PaymentManagementTab';
import { SupportChatTab } from './SupportChatTab';
import { NotificationsCenterTab } from './NotificationsCenterTab';
import { SecretControlRoom } from './security/SecretControlRoom';
import { OwnerSecurityCenter } from './security/OwnerSecurityCenter';
import { HomepageSectionsManagerTab } from './admin/HomepageSectionsManagerTab';
import { SiteSettingsManagerTab } from './admin/SiteSettingsManagerTab';
import { SearchableTunisianLocation } from './admin/SearchableTunisianLocation';
import {
  canOrderShipClient,
  fetchAdminLegalConsents,
  getPaymentStatusTone,
  updateAdminPrivacyRequestStatus,
} from '../lib/payments';
import {
  DEFAULT_LEGAL_PROFILE,
  getLegalConsentErrorMessage,
  resolveLegalDisclosures,
} from '../lib/legal';
import { LegalPreviewModal, type LegalPreviewTopic } from './LegalPreviewModal';
import {
  AdminNotificationDevice,
  AdminNotificationEvent,
  fetchAdminNotifications,
  NotificationSettings,
  showLocalNotificationFallback,
} from '../lib/notifications';
import {
  TUNISIAN_GOVERNORATES,
  getDelegationsForGovernorate,
  getGovernorateName,
  isValidGovernorate,
  normalizeTunisianPhone,
} from '../data/governorates';
import { 
  getAuthorizedOwnerEmail, 
  setAuthorizedOwnerEmail, 
  getAuthorizedOwnerPhone, 
  setAuthorizedOwnerPhone, 
  getOwnerGoogleUser, 
  isOwnerUnlocked,
  setOwnerUnlocked,
  checkServerSession,
  clearOwnerSecuritySession, 
  logoutOwnerServer,
  saveOwnerLockConfig,
  fetchOwnerLockConfig,
  updateAccessCodeServer,
  updatePinServer,
  fetchActiveSessions,
  revokeAllSessionsServer,
  fetchSecuritySystemStatus,
  getAdminAuthHeaders,
  notifySessionExpired,
  obtainMasterKeyStepUpProof,
  createCrossDeviceMasterKeyChallenge,
  pollMasterKeyApprovalStatus,
  completeMasterKeyApprovalLogin
} from '../lib/security';
import { handleStoreImageError, handleStoreImageLoad } from '../lib/imageFallback';
import { normalizeProductImageUrl } from '../lib/imageUrl';
import { formatBytesReadable, uploadProductImageToCloud } from '../lib/mediaUpload';

interface OwnerDashboardProps {
  onNavigate?: (route: string, state?: any) => void;
}

type DashboardTab = 
  | 'overview'
  | 'homepage_sections'
  | 'site_config'
  | 'notifications'
  | 'payment_management'
  | 'owner_security_center'
  | 'account_security'
  | 'secret_control_room'
  | 'footer_info'
  | 'legal_compliance'
  | 'products'
  | 'categories'
  | 'partners'
  | 'banners'
  | 'orders'
  | 'support_chat';

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({ onNavigate }) => {
  const navigate = (route: string, state?: any) => {
    if (onNavigate) {
      onNavigate(route, state);
    } else {
      window.history.pushState(state, '', route);
    }
  };

  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);

  const { 
    products, 
    addProduct, 
    updateProduct, 
    deleteProduct, 
    toggleProductActive,
    companies, 
    addCompany, 
    deleteCompany,
    categories,
    addCategory,
    updateCategory,
    saveCategories,
    syncMarketplaceCategories,
    deleteCategory,
    banners,
    addBanner,
    deleteBanner,
    toggleBannerActive,
    orders, 
    refreshAdminOrders,
    refreshAdminStoreState,
    addManualOrder,
    updateOrderStatus,
    updateOrderInState,
    deleteOrder,
    ownerSettings, 
    updateOwnerSettings,
    siteSettings, 
    updateSiteSettings,
    persistenceStatus,
    language, 
    t 
  } = useStore();

  // Active Tab
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [orderStatusError, setOrderStatusError] = useState<string | null>(null);
  const [tabActionError, setTabActionError] = useState<string>('');
  const [ordersSyncing, setOrdersSyncing] = useState(false);
  const [ordersSyncError, setOrdersSyncError] = useState<string | null>(null);
  const [lastOrdersSyncAt, setLastOrdersSyncAt] = useState<string | null>(null);

  // Notifications Center States
  const [notifsLoading, setNotifsLoading] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState('');
  const [notifUnreadCount, setNotifUnreadCount] = useState(0);
  const [notifEvents, setNotifEvents] = useState<AdminNotificationEvent[]>([]);
  const [notifSubscriptionsCount, setNotifSubscriptionsCount] = useState(0);
  const [notifSubscriptions, setNotifSubscriptions] = useState<AdminNotificationDevice[]>([]);
  const [notifSettings, setNotifSettings] = useState<NotificationSettings>({
    notifyOrders: true,
    notifySecurity: true,
    notifyActivity: true,
    notifySupport: true,
    notifyStorefrontVisitors: true,
  });
  const [liveNotifBanner, setLiveNotifBanner] = useState<AdminNotificationEvent | null>(null);
  const knownNotifIdsRef = React.useRef<Set<string>>(new Set());
  const notifBootstrappedRef = React.useRef(false);

  // Confirmation Delete Modal (2-Step Permanent Hard Delete)
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    step: 1 | 2;
    type: 'product' | 'category' | 'partner' | 'banner' | 'order';
    id: string;
    title: string;
  }>({ isOpen: false, step: 1, type: 'product', id: '', title: '' });
  const [deleteSuccessSummary, setDeleteSuccessSummary] = useState<{
    title: string;
    details: string[];
    notes: string[];
  } | null>(null);

  // 1. Account & Security Form States
  const [editOwnerEmail, setEditOwnerEmail] = useState(ownerSettings.loginEmail || getAuthorizedOwnerEmail());
  const [editOwnerPhone, setEditOwnerPhone] = useState(ownerSettings.primaryPhone || getAuthorizedOwnerPhone());
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailSaveError, setEmailSaveError] = useState('');
  const [emailSavedSuccess, setEmailSavedSuccess] = useState(false);
  const [phoneSaving, setPhoneSaving] = useState(false);
  const [phoneSaveError, setPhoneSaveError] = useState('');
  const [phoneSavedSuccess, setPhoneSavedSuccess] = useState(false);
  const [entitySaving, setEntitySaving] = useState(false);
  const [entityModalError, setEntityModalError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // 1.1 Footer & Store Info Form States
  const [footerDescAr, setFooterDescAr] = useState(siteSettings.description?.ar || '');
  const [footerDescFr, setFooterDescFr] = useState(siteSettings.description?.fr || '');
  const [footerDescEn, setFooterDescEn] = useState(siteSettings.description?.en || '');
  const [footerSupportPhone, setFooterSupportPhone] = useState(siteSettings.supportPhone || '+216 21 511 162');
  const [footerWhatsappPhone, setFooterWhatsappPhone] = useState(siteSettings.whatsappPhone || '21621511162');
  const [footerEmail, setFooterEmail] = useState(siteSettings.officialEmail || 'contact@niapolor.tn');
  const [footerAddressAr, setFooterAddressAr] = useState(siteSettings.addressMultilingual?.ar || siteSettings.address || '');
  const [footerAddressFr, setFooterAddressFr] = useState(siteSettings.addressMultilingual?.fr || '');
  const [footerAddressEn, setFooterAddressEn] = useState(siteSettings.addressMultilingual?.en || '');
  const [footerGov, setFooterGov] = useState(siteSettings.governorate || 'ariana');
  const [footerWorkingHoursAr, setFooterWorkingHoursAr] = useState(siteSettings.workingHours?.ar || '');
  const [footerWorkingHoursFr, setFooterWorkingHoursFr] = useState(siteSettings.workingHours?.fr || '');
  const [footerWorkingHoursEn, setFooterWorkingHoursEn] = useState(siteSettings.workingHours?.en || '');
  const [footerLegalEntity, setFooterLegalEntity] = useState(siteSettings.legalEntityName || '');
  const [footerCommercialId, setFooterCommercialId] = useState(siteSettings.commercialRegisterId || '');
  const [footerReturnDays, setFooterReturnDays] = useState(String(siteSettings.returnWindowDays ?? 7));
  const [footerDeliveryAr, setFooterDeliveryAr] = useState(siteSettings.deliveryTimeEstimate?.ar || '');
  const [footerDeliveryFr, setFooterDeliveryFr] = useState(siteSettings.deliveryTimeEstimate?.fr || '');
  const [footerDeliveryEn, setFooterDeliveryEn] = useState(siteSettings.deliveryTimeEstimate?.en || '');
  const [footerSavedSuccess, setFooterSavedSuccess] = useState(false);
  const [footerSaveError, setFooterSaveError] = useState('');
  const [footerSaving, setFooterSaving] = useState(false);
  const [previewFooterLang, setPreviewFooterLang] = useState<'ar' | 'fr' | 'en'>('ar');

  // 1.2 Legal Compliance & Tunisian Corporate Disclosure Form States
  const initLegal = siteSettings.legalProfile || DEFAULT_LEGAL_PROFILE;
  const [legalEntityInput, setLegalEntityInput] = useState(siteSettings.legalEntityName || '');
  const [legalFormInput, setLegalFormInput] = useState(initLegal.legalForm || '');
  const [legalRneInput, setLegalRneInput] = useState(initLegal.rneNumber || siteSettings.commercialRegisterId || '');
  const [legalTaxIdInput, setLegalTaxIdInput] = useState(initLegal.taxId || '');
  const [legalCapitalInput, setLegalCapitalInput] = useState(initLegal.shareCapital || '');
  const [legalDirectorInput, setLegalDirectorInput] = useState(initLegal.publicationDirector || '');
  const [legalDpoEmailInput, setLegalDpoEmailInput] = useState(initLegal.dpoEmail || '');
  const [legalDpoPhoneInput, setLegalDpoPhoneInput] = useState(initLegal.dpoPhone || '');
  const [legalHostingProviderInput, setLegalHostingProviderInput] = useState(initLegal.hostingProvider || '');
  const [legalHostingAddressInput, setLegalHostingAddressInput] = useState(initLegal.hostingAddress || '');
  const [legalPolicyVersionInput, setLegalPolicyVersionInput] = useState(initLegal.policyVersion || '2026.1');
  const [legalEffectiveDateInput, setLegalEffectiveDateInput] = useState(initLegal.effectiveDate || '2026-01-01');
  const [legalRetractionDaysInput, setLegalRetractionDaysInput] = useState(String(initLegal.retractionDays ?? 10));
  const [legalMediationInput, setLegalMediationInput] = useState(initLegal.mediationContact || '');
  const [legalCustomAr, setLegalCustomAr] = useState(initLegal.customLegalNotice?.ar || '');
  const [legalCustomFr, setLegalCustomFr] = useState(initLegal.customLegalNotice?.fr || '');
  const [legalCustomEn, setLegalCustomEn] = useState(initLegal.customLegalNotice?.en || '');
  const [legalProfileSaving, setLegalProfileSaving] = useState(false);
  const [legalProfileSaved, setLegalProfileSaved] = useState(false);
  const [legalProfileError, setLegalProfileError] = useState('');

  // Legal Consent Audit & Privacy Requests Log
  const [legalConsentFilter, setLegalConsentFilter] = useState<string>('all');
  const [legalAuditEntries, setLegalAuditEntries] = useState<LegalConsentAuditEntry[]>([]);
  const [legalAuditSummary, setLegalAuditSummary] = useState({
    totalConsents: 0,
    checkoutConsents: 0,
    registrationConsents: 0,
    sellerConsents: 0,
    cookieChoices: 0,
    privacyRequests: 0,
    pendingPrivacyRequests: 0,
  });
  const [legalAuditLoading, setLegalAuditLoading] = useState(false);
  const [legalAuditError, setLegalAuditError] = useState('');
  const [legalRequestBusyId, setLegalRequestBusyId] = useState<string | null>(null);
  const [legalPreviewTopic, setLegalPreviewTopic] = useState<LegalPreviewTopic | null>(null);

  // Security & Access Management States (Argon2id)
  const [accessCodeCurrent, setAccessCodeCurrent] = useState('');
  const [accessCodeNew, setAccessCodeNew] = useState('');
  const [accessCodeConfirm, setAccessCodeConfirm] = useState('');
  const [accessCodeStep, setAccessCodeStep] = useState<1 | 2>(1);
  const [accessCodeLoading, setAccessCodeLoading] = useState(false);
  const [accessCodeSuccess, setAccessCodeSuccess] = useState('');
  const [accessCodeError, setAccessCodeError] = useState('');
  const [showAccessCodePlain, setShowAccessCodePlain] = useState(false);

  const [pinCurrent, setPinCurrent] = useState('');
  const [pinNew, setPinNew] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinStep, setPinStep] = useState<1 | 2>(1);
  const [pinLoading, setPinLoading] = useState(false);
  const [pinSuccess, setPinSuccess] = useState('');
  const [pinError, setPinError] = useState('');

  const [activeSessionsList, setActiveSessionsList] = useState<Array<{ id: string; ip: string; userAgent: string; createdAt: string; isCurrent: boolean }>>([]);
  const [sessionsUnauthorized, setSessionsUnauthorized] = useState(false);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsMessage, setSessionsMessage] = useState('');
  const [securityStatusInfo, setSecurityStatusInfo] = useState<{
    argon2idEnabled: boolean;
    hashingAlgorithm: string;
    activeSessionsCount: number;
    updatedAt: string;
    storageMode?: string;
    durablePersistence?: boolean;
    persistence?: {
      provider: string;
      storageMode: string;
      cloudEnabled: boolean;
      durable: boolean;
      isRender: boolean;
      dataDir?: string;
      firestoreProjectId?: string;
      firestoreDatabaseId?: string;
      lastCloudWriteAt: string | null;
      lastCloudError: string | null;
    };
  } | null>(null);

  // Legacy state for compatibility
  const [lockType, setLockType] = useState<'pin' | 'pattern'>('pin');
  const [currentSecretInput, setCurrentSecretInput] = useState('');
  const [newSecretInput, setNewSecretInput] = useState('');
  const [confirmSecretInput, setConfirmSecretInput] = useState('');
  const [secretChangeStep, setSecretChangeStep] = useState<1 | 2>(1);
  const [secretSuccessMessage, setSecretSuccessMessage] = useState('');
  const [secretErrorMessage, setSecretErrorMessage] = useState('');
  const [isChangingPasscode, setIsChangingPasscode] = useState(false);

  // 2. Product Form & Filter States
  const [prodSearch, setProdSearch] = useState('');
  const [showAddProdModal, setShowAddProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);

  const [prodNameAr, setProdNameAr] = useState('');
  const [prodNameFr, setProdNameFr] = useState('');
  const [prodDescAr, setProdDescAr] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodOriginalPrice, setProdOriginalPrice] = useState('');
  const [prodStock, setProdStock] = useState('10');
  const [prodCategory, setProdCategory] = useState('power_tools');
  const [prodCompanyId, setProdCompanyId] = useState(companies[0]?.id || 'comp_echox');
  const [prodGov, setProdGov] = useState('tunis');
  const [prodDelegation, setProdDelegation] = useState(() => getDelegationsForGovernorate('tunis')[0] || '');
  const [prodImagesText, setProdImagesText] = useState('');
  const [prodFeatured, setProdFeatured] = useState(false);

  // Citizen Seller, Product Condition & Delivery Brokerage States
  const [prodSellerType, setProdSellerType] = useState<SellerType>('company');
  const [showOptionalSellerFields, setShowOptionalSellerFields] = useState(false);
  const [prodSellerName, setProdSellerName] = useState('');
  const [prodSellerPhone, setProdSellerPhone] = useState('');
  const [prodSellerGov, setProdSellerGov] = useState('tunis');
  const [prodSellerDelegation, setProdSellerDelegation] = useState(() => getDelegationsForGovernorate('tunis')[0] || '');
  const [prodSellerApproxAddress, setProdSellerApproxAddress] = useState('');
  const [prodSellerApproved, setProdSellerApproved] = useState(false);
  const [prodSellerRegisteredAt, setProdSellerRegisteredAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [prodSellerLastConfirmedAt, setProdSellerLastConfirmedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [prodCondition, setProdCondition] = useState<ProductCondition>('new');
  const [prodPriceNegotiable, setProdPriceNegotiable] = useState(false);
  const [prodAvailabilityStatus, setProdAvailabilityStatus] = useState<ProductAvailabilityStatus>('available');
  const [prodInventoryLocation, setProdInventoryLocation] = useState<ProductInventoryLocation>('niapolor_warehouse');
  const [prodRequiresSellerConfirmation, setProdRequiresSellerConfirmation] = useState(false);
  const [prodSellerConfirmedQty, setProdSellerConfirmedQty] = useState('10');
  const [prodDeliveryAvailable, setProdDeliveryAvailable] = useState(true);
  const [prodDirectPickupAvailable, setProdDirectPickupAvailable] = useState(false);
  const [prodDeliveryCost, setProdDeliveryCost] = useState('');
  const [prodPrepDays, setProdPrepDays] = useState('2');
  const [prodDeliveryHandledBy, setProdDeliveryHandledBy] = useState<DeliveryHandledBy>('niapolor');
  const [prodImgInspecting, setProdImgInspecting] = useState(false);
  const [prodImgUploading, setProdImgUploading] = useState(false);
  const [prodImgUploadProgress, setProdImgUploadProgress] = useState(0);
  const [prodImgUploadStage, setProdImgUploadStage] = useState<'idle' | 'validating' | 'uploading' | 'confirming' | 'done' | 'error'>('idle');
  const [prodImgUploadFileName, setProdImgUploadFileName] = useState('');
  const [prodImgUploadError, setProdImgUploadError] = useState('');
  const [prodImgUploadInfo, setProdImgUploadInfo] = useState<{ format: string; sizeBytes: number; provider: string } | null>(null);
  const [prodImgDomStatus, setProdImgDomStatus] = useState<Record<string, 'ok' | 'error'>>({});
  const [prodImgInspections, setProdImgInspections] = useState<
    Record<
      string,
      {
        ok?: boolean;
        kind?: string;
        format?: string;
        error?: string;
        suggestedImageUrl?: string;
        httpsUpgradeUrl?: string;
      }
    >
  >({});

  // 3. Category Form States
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catId, setCatId] = useState('');
  const [catLabel, setCatLabel] = useState('');
  const [catLabelFr, setCatLabelFr] = useState('');
  const [catLabelEn, setCatLabelEn] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [catOrder, setCatOrder] = useState('');
  const [catVisible, setCatVisible] = useState(true);
  const [catIcon, setCatIcon] = useState('📦');
  const [catDesc, setCatDesc] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catImgUploading, setCatImgUploading] = useState(false);
  const [catImgUploadProgress, setCatImgUploadProgress] = useState(0);
  const [catImgUploadError, setCatImgUploadError] = useState('');
  const [catImgDomError, setCatImgDomError] = useState(false);
  const [catSyncing, setCatSyncing] = useState(false);
  const [catActionNotice, setCatActionNotice] = useState('');
  const [expandedCatIds, setExpandedCatIds] = useState<Record<string, boolean>>({});

  // 4. Partner / Company Form States
  const [showAddPartnerModal, setShowAddPartnerModal] = useState(false);
  const [partnerName, setPartnerName] = useState('');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerEmail, setPartnerEmail] = useState('');
  const [partnerAddress, setPartnerAddress] = useState('');
  const [partnerGov, setPartnerGov] = useState('tunis');
  const [partnerDesc, setPartnerDesc] = useState('');
  const [partnerLogo, setPartnerLogo] = useState('');
  const [partnerLegalForm, setPartnerLegalForm] = useState('');
  const [partnerRneNumber, setPartnerRneNumber] = useState('');
  const [partnerTaxId, setPartnerTaxId] = useState('');
  const [partnerAgreementAccepted, setPartnerAgreementAccepted] = useState(false);

  // 5. Banner Form States
  const [showAddBannerModal, setShowAddBannerModal] = useState(false);
  const [bannerTag, setBannerTag] = useState('عروض حصرية');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerGradient, setBannerGradient] = useState('from-[#FF6B00] via-[#F97316] to-[#E05E00]');

  // 6. Orders States & Manual Order Form
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderPaymentFilter, setOrderPaymentFilter] = useState<string>('all');
  const [cancelOrderPrompt, setCancelOrderPrompt] = useState<{ orderId: string; trackingNumber: string } | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [orderStatusSuccess, setOrderStatusSuccess] = useState<string | null>(null);
  const [showAddManualOrderModal, setShowAddManualOrderModal] = useState(false);
  const [manualCustName, setManualCustName] = useState('');
  const [manualCustPhone, setManualCustPhone] = useState('');
  const [manualGov, setManualGov] = useState('tunis');
  const [manualCity, setManualCity] = useState('المدينة');
  const [manualAmount, setManualAmount] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  // Authorization Check: exclusively protected by ECHOX VAULT server-side session
  useEffect(() => {
    let cancelled = false;
    const hadUnlockedSession = isOwnerUnlocked();

    async function guard() {
      const serverUnlocked = await checkServerSession();
      if (cancelled) return;

      if (!serverUnlocked) {
        clearOwnerSecuritySession();
        window.history.replaceState({}, '', '/');
        navigate('/');
        if (hadUnlockedSession) {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('echox_session_expired'));
          }, 50);
        }
        return;
      }

      setOwnerUnlocked(true);
      setAuthorized(true);
      setChecking(false);
    }

    void guard();
    return () => { cancelled = true; };
  }, []);

  // Sync Footer form states whenever siteSettings updates
  useEffect(() => {
    setFooterDescAr(siteSettings.description?.ar || '');
    setFooterDescFr(siteSettings.description?.fr || '');
    setFooterDescEn(siteSettings.description?.en || '');
    setFooterSupportPhone(siteSettings.supportPhone || '');
    setFooterWhatsappPhone(siteSettings.whatsappPhone || '');
    setFooterEmail(siteSettings.officialEmail || '');
    setFooterAddressAr(siteSettings.addressMultilingual?.ar || siteSettings.address || '');
    setFooterAddressFr(siteSettings.addressMultilingual?.fr || '');
    setFooterAddressEn(siteSettings.addressMultilingual?.en || '');
    setFooterGov(siteSettings.governorate || 'ariana');
    setFooterWorkingHoursAr(siteSettings.workingHours?.ar || '');
    setFooterWorkingHoursFr(siteSettings.workingHours?.fr || '');
    setFooterWorkingHoursEn(siteSettings.workingHours?.en || '');
    setFooterLegalEntity(siteSettings.legalEntityName || '');
    setFooterCommercialId(siteSettings.commercialRegisterId || '');
    setFooterReturnDays(String(siteSettings.returnWindowDays ?? 7));
    setFooterDeliveryAr(siteSettings.deliveryTimeEstimate?.ar || '');
    setFooterDeliveryFr(siteSettings.deliveryTimeEstimate?.fr || '');
    setFooterDeliveryEn(siteSettings.deliveryTimeEstimate?.en || '');

    const lp = siteSettings.legalProfile || DEFAULT_LEGAL_PROFILE;
    setLegalEntityInput(siteSettings.legalEntityName || '');
    setLegalFormInput(lp.legalForm || '');
    setLegalRneInput(lp.rneNumber || siteSettings.commercialRegisterId || '');
    setLegalTaxIdInput(lp.taxId || '');
    setLegalCapitalInput(lp.shareCapital || '');
    setLegalDirectorInput(lp.publicationDirector || '');
    setLegalDpoEmailInput(lp.dpoEmail || '');
    setLegalDpoPhoneInput(lp.dpoPhone || '');
    setLegalHostingProviderInput(lp.hostingProvider || '');
    setLegalHostingAddressInput(lp.hostingAddress || '');
    setLegalPolicyVersionInput(lp.policyVersion || '2026.1');
    setLegalEffectiveDateInput(lp.effectiveDate || '2026-01-01');
    setLegalRetractionDaysInput(String(lp.retractionDays ?? 10));
    setLegalMediationInput(lp.mediationContact || '');
    setLegalCustomAr(lp.customLegalNotice?.ar || '');
    setLegalCustomFr(lp.customLegalNotice?.fr || '');
    setLegalCustomEn(lp.customLegalNotice?.en || '');
  }, [siteSettings]);

  const loadLegalAudit = async (filterSource = legalConsentFilter) => {
    setLegalAuditLoading(true);
    setLegalAuditError('');
    try {
      const data = await fetchAdminLegalConsents(filterSource, 120);
      setLegalAuditEntries(data.entries);
      setLegalAuditSummary(data.summary);
    } catch (err: any) {
      setLegalAuditError(err?.message || 'تعذر تحميل سجل الموافقات القانونية.');
    } finally {
      setLegalAuditLoading(false);
    }
  };

  useEffect(() => {
    if (!authorized || activeTab !== 'legal_compliance') return;
    void loadLegalAudit(legalConsentFilter);
  }, [authorized, activeTab, legalConsentFilter]);

  useEffect(() => {
    if (ownerSettings.loginEmail) setEditOwnerEmail(ownerSettings.loginEmail);
    if (ownerSettings.primaryPhone) setEditOwnerPhone(ownerSettings.primaryPhone);
  }, [ownerSettings.loginEmail, ownerSettings.primaryPhone]);

  useEffect(() => {
    if (authorized) {
      void refreshAdminStoreState();
    }
  }, [authorized]);

  // Load Active Sessions & Security Engine Status
  useEffect(() => {
    let active = true;
    async function loadSessionsAndStatus() {
      try {
        const sess = await fetchActiveSessions();
        if (active && sess) {
          setSessionsUnauthorized(Boolean(sess.unauthorized));
          if (sess.sessions) setActiveSessionsList(sess.sessions);
        }
        const stat = await fetchSecuritySystemStatus();
        if (active && stat) {
          setSecurityStatusInfo(stat);
        }
      } catch (err) {
        console.warn('Security info load notice:', err);
      }
    }
    void loadSessionsAndStatus();
    const handleRefreshed = () => {
      if (active) {
        setSessionsUnauthorized(false);
        void loadSessionsAndStatus();
        void refreshAdminStoreState();
      }
    };
    window.addEventListener('echox_session_refreshed', handleRefreshed);
    return () => {
      active = false;
      window.removeEventListener('echox_session_refreshed', handleRefreshed);
    };
  }, [activeTab]);

  // Live Sync Server Orders into Admin Room (on open, tab focus, and 20s poll)
  const triggerOrdersSync = async (silent = false) => {
    if (!silent) setOrdersSyncing(true);
    const res = await refreshAdminOrders();
    if (!silent) setOrdersSyncing(false);
    if (res.ok) {
      setOrdersSyncError(null);
      setLastOrdersSyncAt(new Date().toISOString());
    } else if (!silent) {
      setOrdersSyncError(res.error || 'تعذر جلب الطلبات الجديدة من الخادم.');
    }
  };

  useEffect(() => {
    if (!authorized) return;
    if (activeTab === 'overview' || activeTab === 'orders') {
      void triggerOrdersSync(false);
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void triggerOrdersSync(true);
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [authorized, activeTab]);

  // Live Control Room Notifications Sync & Polling (15s)
  const syncAdminNotifications = async (showSpinner = false) => {
    if (showSpinner) setNotifsLoading(true);
    const res = await fetchAdminNotifications();
    if (showSpinner) setNotifsLoading(false);
    if (res.unauthorized) return;

    if (res.vapidPublicKey) setVapidPublicKey(res.vapidPublicKey);
    setNotifUnreadCount(res.unreadCount);
    setNotifSubscriptionsCount(res.subscriptionsCount);
    setNotifSubscriptions(res.subscriptions);
    setNotifSettings(res.settings);

    const incoming = res.events || [];
    setNotifEvents(incoming);

    if (!notifBootstrappedRef.current) {
      incoming.forEach((ev) => knownNotifIdsRef.current.add(ev.id));
      notifBootstrappedRef.current = true;
    } else {
      const freshUnread = incoming.filter((ev) => !ev.read && !knownNotifIdsRef.current.has(ev.id));
      incoming.forEach((ev) => knownNotifIdsRef.current.add(ev.id));
      if (freshUnread.length > 0) {
        const newest = freshUnread[0];
        setLiveNotifBanner(newest);
        void showLocalNotificationFallback(newest);
      }
    }
  };

  useEffect(() => {
    if (!authorized) return;
    void syncAdminNotifications(activeTab === 'notifications');
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncAdminNotifications(false);
      }
    }, 15000);
    const onRefreshed = () => void syncAdminNotifications(false);
    window.addEventListener('echox_session_refreshed', onRefreshed);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('echox_session_refreshed', onRefreshed);
    };
  }, [authorized, activeTab]);

  if (checking) {
    if (!isOwnerUnlocked()) return null;
    return (
      <div className="min-h-[85vh] flex items-center justify-center bg-[#0B0B0D] text-[#F7F6F3]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-3 border-[#FF6B00] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-bold text-[#B5B0A8]">جارٍ التحقق من صلاحيات مركز التحكم (Argon2id)...</span>
        </div>
      </div>
    );
  }

  if (!authorized) return null;

  const handleLogout = async () => {
    clearOwnerSecuritySession();
    await logoutOwnerServer();
    navigate('/');
  };

  // Calculations for KPI Cards
  const totalSales = orders.reduce((sum, o) => sum + (o.status !== 'cancelled' ? o.totalAmount : 0), 0);
  const totalOrdersCount = orders.length;
  const newOrdersCount = orders.filter(o => o.status === 'new').length;
  const completedOrdersCount = orders.filter(o => o.status === 'delivered').length;

  // Handlers for Account & Security
  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = editOwnerEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setEmailSaveError('يرجى إدخال بريد إلكتروني صالح.');
      return;
    }
    setEmailSaving(true);
    setEmailSaveError('');
    setEmailSavedSuccess(false);
    const res = await updateOwnerSettings({ loginEmail: cleanEmail });
    setEmailSaving(false);
    if (res.ok) {
      setAuthorizedOwnerEmail(cleanEmail);
      setEmailSavedSuccess(true);
      setTimeout(() => setEmailSavedSuccess(false), 3000);
    } else {
      setEmailSaveError(res.error || 'تعذر حفظ البريد الإلكتروني على الخادم الدائم.');
    }
  };

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = editOwnerPhone.trim();
    if (!cleanPhone) {
      setPhoneSaveError('يرجى إدخال رقم هاتف صالح.');
      return;
    }
    setPhoneSaving(true);
    setPhoneSaveError('');
    setPhoneSavedSuccess(false);
    const ownerRes = await updateOwnerSettings({ primaryPhone: cleanPhone, secondaryPhone: cleanPhone });
    if (!ownerRes.ok) {
      setPhoneSaving(false);
      setPhoneSaveError(ownerRes.error || 'تعذر حفظ رقم الهاتف في إعدادات المالك على الخادم.');
      return;
    }
    const siteRes = await updateSiteSettings({
      supportPhone: cleanPhone,
      whatsappPhone: cleanPhone.replace(/\D/g, ''),
    });
    setPhoneSaving(false);
    if (siteRes.ok) {
      setAuthorizedOwnerPhone(cleanPhone);
      setPhoneSavedSuccess(true);
      setTimeout(() => setPhoneSavedSuccess(false), 3000);
    } else {
      setPhoneSaveError(siteRes.error || 'تعذر حفظ رقم الهاتف في بيانات المتجر الدائمة.');
    }
  };

  // Handler for Footer & Store Info Form Save
  const handleSaveFooterSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFooterSaving(true);
    setFooterSaveError('');
    setFooterSavedSuccess(false);

    const cleanWhatsapp = footerWhatsappPhone.replace(/\D/g, '');

    const updated: Partial<SiteSettings> = {
      description: {
        ar: footerDescAr.trim() || siteSettings.description.ar,
        fr: footerDescFr.trim() || siteSettings.description.fr || footerDescAr.trim(),
        en: footerDescEn.trim() || siteSettings.description.en || footerDescAr.trim()
      },
      supportPhone: footerSupportPhone.trim() || siteSettings.supportPhone,
      whatsappPhone: cleanWhatsapp || siteSettings.whatsappPhone,
      officialEmail: footerEmail.trim() || siteSettings.officialEmail,
      address: footerAddressAr.trim() || siteSettings.address,
      addressMultilingual: {
        ar: footerAddressAr.trim() || siteSettings.address,
        fr: footerAddressFr.trim() || footerAddressAr.trim(),
        en: footerAddressEn.trim() || footerAddressAr.trim()
      },
      governorate: footerGov || siteSettings.governorate,
      workingHours: {
        ar: footerWorkingHoursAr.trim() || siteSettings.workingHours.ar,
        fr: footerWorkingHoursFr.trim() || siteSettings.workingHours.fr,
        en: footerWorkingHoursEn.trim() || siteSettings.workingHours.en
      },
      legalEntityName: footerLegalEntity.trim(),
      commercialRegisterId: footerCommercialId.trim(),
      returnWindowDays: Math.min(90, Math.max(1, Number(footerReturnDays) || 7)),
      deliveryTimeEstimate: {
        ar: footerDeliveryAr.trim(),
        fr: footerDeliveryFr.trim(),
        en: footerDeliveryEn.trim(),
      }
    };

    const res = await updateSiteSettings(updated);
    setFooterSaving(false);

    if (!res.ok) {
      setFooterSaveError(res.error || 'تعذر حفظ التعديلات على الخادم.');
      return;
    }

    setFooterSavedSuccess(true);
    setTimeout(() => setFooterSavedSuccess(false), 4000);
  };

  const handleSaveLegalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLegalProfileSaving(true);
    setLegalProfileError('');
    setLegalProfileSaved(false);

    const parsedRetraction = Math.min(90, Math.max(1, Number(legalRetractionDaysInput) || 10));
    const res = await updateSiteSettings({
      legalEntityName: legalEntityInput.trim(),
      commercialRegisterId: legalRneInput.trim(),
      legalProfile: {
        legalForm: legalFormInput.trim(),
        rneNumber: legalRneInput.trim(),
        taxId: legalTaxIdInput.trim(),
        shareCapital: legalCapitalInput.trim(),
        publicationDirector: legalDirectorInput.trim(),
        dpoEmail: legalDpoEmailInput.trim(),
        dpoPhone: legalDpoPhoneInput.trim(),
        hostingProvider: legalHostingProviderInput.trim(),
        hostingAddress: legalHostingAddressInput.trim(),
        policyVersion: legalPolicyVersionInput.trim() || '2026.1',
        effectiveDate: legalEffectiveDateInput.trim() || '2026-01-01',
        retractionDays: parsedRetraction,
        mediationContact: legalMediationInput.trim(),
        customLegalNotice: {
          ar: legalCustomAr.trim(),
          fr: legalCustomFr.trim(),
          en: legalCustomEn.trim(),
        },
      },
    });

    setLegalProfileSaving(false);
    if (!res.ok) {
      setLegalProfileError(res.error || 'تعذر حفظ المعطيات القانونية على الخادم.');
      return;
    }

    setLegalProfileSaved(true);
    setTimeout(() => setLegalProfileSaved(false), 4000);
  };

  const awaitCrossDeviceProof = async (
    actionLabel: string,
    onPendingMessage: (msg: string) => void
  ): Promise<string | null> => {
    // Try direct biometric Master Key assertion on primary device first
    const direct = await obtainMasterKeyStepUpProof(actionLabel);
    if (direct.success && direct.masterKeyProof) {
      return direct.masterKeyProof;
    }

    // Fall back to remote approval request on Samsung Galaxy A05
    const ch = await createCrossDeviceMasterKeyChallenge(actionLabel);
    if (!ch.success || !ch.approvalId || !ch.pollSecret) {
      return null;
    }
    onPendingMessage('بانتظار موافقة المفتاح الرئيسي (Samsung Galaxy A05) — افتح الهاتف ووافق بالبصمة...');

    const startedAt = Date.now();
    while (Date.now() - startedAt < 180000) {
      await new Promise((r) => setTimeout(r, 2000));
      const st = await pollMasterKeyApprovalStatus(ch.approvalId, ch.pollSecret);
      if (st.status === 'approved') {
        const completed = await completeMasterKeyApprovalLogin({
          approvalId: ch.approvalId,
          pollSecret: ch.pollSecret,
        });
        if (completed.success && completed.masterKeyProof) {
          return completed.masterKeyProof;
        }
        return null;
      }
      if (st.status === 'rejected' || st.status === 'expired') {
        return null;
      }
    }
    return null;
  };

  // Handlers for Centralized Argon2id Security & Access Management
  const handleUpdateAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccessCodeError('');
    setAccessCodeSuccess('');

    if (accessCodeStep === 1) {
      if (!accessCodeCurrent.trim()) {
        setAccessCodeError('يرجى إدخال رمز الوصول أو الـ PIN الحالي للمتابعة.');
        return;
      }
      setAccessCodeStep(2);
    } else {
      if (accessCodeNew.trim().length < 4) {
        setAccessCodeError('رمز الوصول الجديد يجب أن يتكون من 4 خانات على الأقل.');
        return;
      }
      if (accessCodeNew.trim() !== accessCodeConfirm.trim()) {
        setAccessCodeError('تأكيد رمز الوصول غير متطابق مع الرمز الجديد!');
        return;
      }

      setAccessCodeLoading(true);
      let res = await updateAccessCodeServer(accessCodeCurrent.trim(), accessCodeNew.trim());
      if (!res.success && res.requiresMasterKeyAuth) {
        const mkProof = await awaitCrossDeviceProof('update_access_code', (m) => setAccessCodeSuccess(m));
        if (mkProof) {
          res = await updateAccessCodeServer(accessCodeCurrent.trim(), accessCodeNew.trim(), {
            masterKeyProof: mkProof,
          });
        }
      }
      setAccessCodeLoading(false);

      if (res.success) {
        setAccessCodeSuccess('تم تحديث وتشفير رمز الوصول السري بنجاح ببصمة Argon2id خادمياً ✓ (فعال فورياً)');
        setAccessCodeCurrent('');
        setAccessCodeNew('');
        setAccessCodeConfirm('');
        setAccessCodeStep(1);
        setTimeout(() => setAccessCodeSuccess(''), 5000);
      } else {
        setAccessCodeSuccess('');
        setAccessCodeError(res.error || 'حدث خطأ أثناء تحديث رمز الوصول.');
      }
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');

    if (pinStep === 1) {
      if (!pinCurrent.trim()) {
        setPinError('يرجى إدخال رمز PIN الحالي للمتابعة.');
        return;
      }
      setPinStep(2);
    } else {
      const cleanNew = pinNew.trim();
      if (cleanNew.length !== 6 || !/^\d{6}$/.test(cleanNew)) {
        setPinError('يجب أن يتكون رمز الـ PIN الجديد من 6 أرقام رقمية بالضبط (0-9).');
        return;
      }
      if (cleanNew !== pinConfirm.trim()) {
        setPinError('تأكيد رمز الـ PIN غير متطابق مع الرمز الجديد!');
        return;
      }

      setPinLoading(true);
      let res = await updatePinServer(pinCurrent.trim(), cleanNew);
      if (!res.success && res.requiresMasterKeyAuth) {
        const mkProof = await awaitCrossDeviceProof('update_pin', (m) => setPinSuccess(m));
        if (mkProof) {
          res = await updatePinServer(pinCurrent.trim(), cleanNew, {
            masterKeyProof: mkProof,
          });
        }
      }
      setPinLoading(false);

      if (res.success) {
        setPinSuccess('تم تحديث وتشفير رمز PIN الجديد بنجاح ببصمة Argon2id خادمياً ✓ (فعال فورياً)');
        setPinCurrent('');
        setPinNew('');
        setPinConfirm('');
        setPinStep(1);
        setTimeout(() => setPinSuccess(''), 5000);
      } else {
        setPinSuccess('');
        setPinError(res.error || 'رمز PIN الحالي غير صحيح أو حدث خطأ أثناء التحديث.');
      }
    }
  };

  const handleRevokeAllSessions = async () => {
    setSessionsLoading(true);
    const res = await revokeAllSessionsServer();
    setSessionsLoading(false);
    setSessionsMessage(res.message || 'تم إلغاء كافة الجلسات الأخرى بنجاح.');
    const sess = await fetchActiveSessions();
    if (sess && sess.sessions) {
      setActiveSessionsList(sess.sessions);
    }
    setTimeout(() => setSessionsMessage(''), 4000);
  };

  const replaceProdImageLine = (oldRaw: string, replacement: string) => {
    const lines = prodImagesText.split('\n').map(s => s.trim()).filter(Boolean);
    const updated = lines.map(l => (l === oldRaw ? replacement : l));
    setProdImagesText(updated.join('\n'));
    setProdImgDomStatus(prev => {
      const next = { ...prev };
      delete next[oldRaw];
      return next;
    });
    setProdImgInspections(prev => {
      const next = { ...prev };
      delete next[oldRaw];
      return next;
    });
  };

  const handleInspectProductImages = async () => {
    const lines = prodImagesText.split('\n').map(s => s.trim()).filter(Boolean);
    if (lines.length === 0) return;

    setProdImgInspecting(true);
    setEntityModalError('');
    const nextInspections: typeof prodImgInspections = { ...prodImgInspections };
    const nextLines: string[] = [];

    for (const line of lines) {
      const norm = normalizeProductImageUrl(line);
      let targetUrl = line;
      if (norm.issue === 'cloud_share_link') {
        nextInspections[norm.url || line] = {
          ok: false,
          kind: 'webpage',
          error: norm.reason,
        };
        nextLines.push(targetUrl);
        continue;
      }
      if (norm.transformedFrom && norm.url && !norm.issue) {
        targetUrl = norm.url;
      }

      try {
        const res = await fetch('/api/admin/media/inspect', {
          method: 'POST',
          headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({ url: targetUrl }),
        });
        if (res.status === 401 || res.status === 403) {
          notifySessionExpired();
          setEntityModalError('انتهت جلسة المالك؛ يرجى إعادة المصادقة لفحص الروابط.');
          break;
        }
        const data = await res.json().catch(() => null);
        if (data?.success && data.result) {
          const r = data.result;
          if (r.ok && r.directUrl && !r.directUrl.startsWith('data:')) {
            targetUrl = r.normalizedUrl || r.directUrl;
          }
          nextInspections[targetUrl] = {
            ok: r.ok,
            kind: r.kind,
            format: r.format,
            error: r.error,
            suggestedImageUrl: r.suggestedImageUrl,
            httpsUpgradeUrl: r.httpsUpgradeUrl,
          };
        }
      } catch {
        nextInspections[targetUrl] = {
          ok: false,
          kind: 'error',
          error: 'تعذر فحص الرابط عبر الخادم حالياً.',
        };
      }
      nextLines.push(targetUrl);
    }

    setProdImagesText(nextLines.join('\n'));
    setProdImgInspections(nextInspections);
    setProdImgInspecting(false);
  };

  const handleLocalImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setEntityModalError('');
    setProdImgUploadError('');
    setProdImgUploadInfo(null);
    setProdImgUploading(true);
    setProdImgUploadProgress(2);
    setProdImgUploadStage('validating');

    let succeededCount = 0;

    try {
      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        setProdImgUploadFileName(file.name || `صورة ${idx + 1}`);
        const uploaded = await uploadProductImageToCloud(file, {
          onProgress: (pct, stage) => {
            const overallPct = Math.round(((idx + pct / 100) / files.length) * 100);
            setProdImgUploadProgress(overallPct);
            setProdImgUploadStage(stage);
          },
        });

        // Only append permanent URL AFTER server/cloud storage explicitly confirms persistence
        setProdImagesText(prev => (prev.trim() ? `${prev.trim()}\n${uploaded.url}` : uploaded.url));
        setProdImgInspections(prev => ({
          ...prev,
          [uploaded.url]: {
            ok: true,
            kind: 'image',
            format: uploaded.format,
          },
        }));
        setProdImgUploadInfo({
          format: uploaded.format,
          sizeBytes: uploaded.sizeBytes,
          provider: uploaded.provider,
        });
        succeededCount++;
      }

      if (succeededCount > 0) {
        setProdImgUploadProgress(100);
        setProdImgUploadStage('done');
      }
    } catch (err: any) {
      const msg = err?.message || 'فشل رفع الصورة إلى التخزين السحابي الدائم.';
      setProdImgUploadStage('error');
      setProdImgUploadProgress(0);
      setProdImgUploadError(msg);
      setEntityModalError(msg);
    } finally {
      setProdImgUploading(false);
    }
  };

  const resetProductForm = (defaultSellerType: SellerType = 'company') => {
    const today = new Date().toISOString().slice(0, 10);
    const defaultDel = getDelegationsForGovernorate('tunis')[0] || '';
    setEntityModalError('');
    setEditingProd(null);
    setProdNameAr('');
    setProdNameFr('');
    setProdDescAr('');
    setProdPrice('');
    setProdOriginalPrice('');
    setProdCategory('power_tools');
    setProdCompanyId(companies[0]?.id || 'comp_echox');
    setProdGov('tunis');
    setProdDelegation(defaultDel);
    setProdImagesText('');
    setProdFeatured(false);

    setProdSellerType(defaultSellerType);
    setShowOptionalSellerFields(false);
    setProdSellerName('');
    setProdSellerPhone('');
    setProdSellerGov('tunis');
    setProdSellerDelegation(defaultDel);
    setProdSellerApproxAddress('');
    setProdSellerApproved(defaultSellerType !== 'citizen');
    setProdSellerRegisteredAt(today);
    setProdSellerLastConfirmedAt(today);
    setProdCondition('new');
    setProdPriceNegotiable(false);
    setProdAvailabilityStatus(defaultSellerType === 'citizen' ? 'needs_confirmation' : 'available');
    setProdInventoryLocation(defaultSellerType === 'citizen' ? 'original_seller' : 'niapolor_warehouse');
    setProdRequiresSellerConfirmation(defaultSellerType === 'citizen');
    setProdStock(defaultSellerType === 'citizen' ? '1' : '10');
    setProdSellerConfirmedQty(defaultSellerType === 'citizen' ? '1' : '10');
    setProdDeliveryAvailable(true);
    setProdDirectPickupAvailable(defaultSellerType === 'citizen');
    setProdDeliveryCost('');
    setProdPrepDays('2');
    setProdDeliveryHandledBy(defaultSellerType === 'citizen' ? 'seller_coordinated' : 'niapolor');

    setProdImgDomStatus({});
    setProdImgInspections({});
    setProdImgUploadProgress(0);
    setProdImgUploadStage('idle');
    setProdImgUploadFileName('');
    setProdImgUploadError('');
    setProdImgUploadInfo(null);
  };

  const handleSellerTypeChange = (nextType: SellerType) => {
    setProdSellerType(nextType);
    if (!editingProd) {
      if (nextType === 'citizen') {
        // Citizen items NEVER default to NIAPOLOR warehouse stock or auto-publish without owner consent
        setProdInventoryLocation('original_seller');
        setProdAvailabilityStatus('needs_confirmation');
        setProdRequiresSellerConfirmation(true);
        setProdDeliveryHandledBy('seller_coordinated');
        setProdDirectPickupAvailable(true);
        setProdSellerApproved(false);
        if (prodStock === '10' || !prodStock) {
          setProdStock('1');
          setProdSellerConfirmedQty('1');
        }
      } else {
        setProdInventoryLocation('niapolor_warehouse');
        setProdAvailabilityStatus('available');
        setProdRequiresSellerConfirmation(false);
        setProdDeliveryHandledBy('niapolor');
        setProdDirectPickupAvailable(false);
        if (prodStock === '1' || !prodStock) {
          setProdStock('10');
          setProdSellerConfirmedQty('10');
        }
      }
    }
  };

  // Handlers for Products
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodNameAr.trim() || !prodPrice) return;
    if (prodImgUploading) {
      setEntityModalError('يرجى انتظار اكتمال رفع الصورة وتأكيد تخزينها أولاً.');
      return;
    }

    // Validate citizen seller required private fields
    if (prodSellerType === 'citizen') {
      if (!prodSellerName.trim()) {
        setEntityModalError('يرجى إدخال اسم صاحب المنتج (المواطن البائع).');
        return;
      }
      const phoneCheck = normalizeTunisianPhone(prodSellerPhone);
      if (!phoneCheck.valid) {
        setEntityModalError('يرجى إدخال رقم هاتف تونسي صحيح للبائع (8 أرقام، مثال: 21511162).');
        return;
      }
      if (!isValidGovernorate(prodSellerGov)) {
        setEntityModalError('يرجى اختيار الولاية التونسية لصاحب المنتج.');
        return;
      }
    } else if (prodSellerPhone.trim() && !normalizeTunisianPhone(prodSellerPhone).valid) {
      setEntityModalError('صيغة رقم هاتف البائع غير صالحة (يجب أن يكون رقماً تونسياً من 8 أرقام).');
      return;
    }

    setEntitySaving(true);
    setEntityModalError('');

    const rawLines = prodImagesText.split('\n').map(s => s.trim()).filter(Boolean);
    const normalizedImgs: string[] = [];

    for (const line of rawLines) {
      const norm = normalizeProductImageUrl(line);
      if (norm.issue && norm.issue !== 'empty') {
        setEntitySaving(false);
        setEntityModalError(norm.reason || `رابط الصورة غير صالح: ${line}`);
        return;
      }
      const inspected = prodImgInspections[norm.url] || prodImgInspections[line];
      if (inspected && inspected.ok === false) {
        setEntitySaving(false);
        setEntityModalError(inspected.error || `الرابط لا يعود بصورة صالحة: ${line}`);
        return;
      }
      if (prodImgDomStatus[norm.url] === 'error' || prodImgDomStatus[line] === 'error') {
        setEntitySaving(false);
        setEntityModalError(
          'تعذر تحميل إحدى صور المنتج لأن الرابط غير مباشر أو مكسور. يرجى استخدام رابط صورة مباشر (JPEG / PNG / WebP) أو رفع الصورة عبر زر «رفع صورة».'
        );
        return;
      }
      if (norm.url) {
        normalizedImgs.push(norm.url);
      }
    }

    const selectedComp = companies.find(c => c.id === prodCompanyId);
    const parsedPrepDays = Math.max(0, parseInt(prodPrepDays, 10) || 2);
    const parsedStockRaw = Math.max(0, parseInt(prodStock, 10) || 0);
    const parsedConfirmedQty = Math.max(0, parseInt(prodSellerConfirmedQty, 10) || parsedStockRaw);
    const effectiveStock = prodAvailabilityStatus === 'out_of_stock' ? 0 : parsedStockRaw;
    const parsedDeliveryCost = prodDeliveryCost.trim() ? Math.max(0, parseFloat(prodDeliveryCost) || 0) : undefined;

    const cleanPhoneNorm = prodSellerPhone.trim() ? normalizeTunisianPhone(prodSellerPhone) : null;
    const hasSellerBlock =
      prodSellerType === 'citizen' ||
      showOptionalSellerFields ||
      Boolean(prodSellerName.trim() || prodSellerPhone.trim() || prodSellerApproxAddress.trim());

    const privateSellerPayload: PrivateSellerInfo | undefined = hasSellerBlock
      ? {
          sellerName: prodSellerName.trim() || selectedComp?.name || '',
          sellerPhone: cleanPhoneNorm?.valid
            ? cleanPhoneNorm.normalized
            : prodSellerPhone.trim() || selectedComp?.phone || '',
          governorate: prodSellerGov || prodGov,
          ...(prodSellerDelegation ? { delegation: prodSellerDelegation } : {}),
          ...(prodSellerApproxAddress.trim() ? { approximateAddress: prodSellerApproxAddress.trim() } : {}),
          approvedForListing: prodSellerType === 'citizen' ? prodSellerApproved : true,
          registeredAt: prodSellerRegisteredAt || new Date().toISOString().slice(0, 10),
          lastAvailabilityConfirmedAt: prodSellerLastConfirmedAt || new Date().toISOString().slice(0, 10),
        }
      : undefined;

    const deliveryInfoPayload = {
      deliveryAvailable: prodDeliveryAvailable,
      directPickupAvailable: prodDirectPickupAvailable,
      governorate: prodGov,
      ...(prodDelegation ? { delegation: prodDelegation } : {}),
      ...(parsedDeliveryCost !== undefined ? { deliveryCost: parsedDeliveryCost } : {}),
      preparationTimeDays: parsedPrepDays,
      deliveryHandledBy: prodDeliveryHandledBy,
    };

    // Never expose citizen's personal name via public companyName; never publish citizen listing without consent
    const publicCompanyId =
      prodSellerType === 'citizen' ? 'niapolor_citizen_mediation' : prodCompanyId;
    const publicCompanyName =
      prodSellerType === 'citizen'
        ? 'وساطة NIAPOLOR الموثوقة'
        : selectedComp?.name || editingProd?.companyName || 'NIAPOLOR Distribution';
    const nextActive =
      prodSellerType === 'citizen'
        ? Boolean(prodSellerApproved)
        : editingProd
        ? editingProd.active
        : true;

    const sharedFields: Partial<Product> = {
      name: { ar: prodNameAr, fr: prodNameFr || prodNameAr, en: prodNameAr },
      description: {
        ar: prodDescAr || editingProd?.description.ar || '',
        fr: prodDescAr || editingProd?.description.fr || '',
        en: prodDescAr || editingProd?.description.en || '',
      },
      category: prodCategory,
      price: parseFloat(prodPrice) || 0,
      originalPrice: prodOriginalPrice ? parseFloat(prodOriginalPrice) : undefined,
      stock: effectiveStock,
      companyId: publicCompanyId,
      companyName: publicCompanyName,
      governorate: prodGov,
      ...(prodDelegation ? { delegation: prodDelegation } : {}),
      featured: prodFeatured,
      active: nextActive,
      deliveryTimeDays: parsedPrepDays,
      sellerType: prodSellerType,
      condition: prodCondition,
      priceNegotiable: prodPriceNegotiable,
      availabilityStatus: prodAvailabilityStatus,
      inventoryLocation: prodInventoryLocation,
      requiresSellerConfirmation: prodRequiresSellerConfirmation,
      sellerConfirmedQuantity: parsedConfirmedQty,
      deliveryInfo: deliveryInfoPayload,
      ...(privateSellerPayload ? { privateSellerInfo: privateSellerPayload } : {}),
    };

    const res = editingProd
      ? await updateProduct(editingProd.id, {
          ...sharedFields,
          images: normalizedImgs.length > 0 ? normalizedImgs : editingProd.images,
        })
      : await addProduct({
          ...(sharedFields as Omit<Product, 'id' | 'reviews' | 'rating' | 'reviewCount'>),
          images: normalizedImgs.length > 0 ? normalizedImgs : ['/assets/images/niapolor-badge.webp'],
        });

    setEntitySaving(false);
    if (!res.ok) {
      setEntityModalError(res.error || 'تعذر حفظ المنتج على الخادم الدائم.');
      return;
    }

    setShowAddProdModal(false);
    resetProductForm('company');
  };

  const openEditProduct = (p: Product) => {
    const today = new Date().toISOString().slice(0, 10);
    const inferredSellerType: SellerType = p.sellerType || 'company';
    const prodGovVal = p.deliveryInfo?.governorate || p.governorate || 'tunis';
    const prodDelVal =
      p.deliveryInfo?.delegation ||
      p.delegation ||
      getDelegationsForGovernorate(prodGovVal)[0] ||
      '';
    const sellerGovVal = p.privateSellerInfo?.governorate || prodGovVal;
    const sellerDelVal =
      p.privateSellerInfo?.delegation ||
      prodDelVal ||
      getDelegationsForGovernorate(sellerGovVal)[0] ||
      '';

    setEntityModalError('');
    setEditingProd(p);
    setProdNameAr(p.name.ar);
    setProdNameFr(p.name.fr || p.name.ar);
    setProdDescAr(p.description.ar);
    setProdPrice(p.price.toString());
    setProdOriginalPrice(p.originalPrice ? p.originalPrice.toString() : '');
    setProdStock(p.stock.toString());
    setProdCategory(p.category);
    setProdCompanyId(
      inferredSellerType === 'citizen'
        ? companies[0]?.id || p.companyId
        : p.companyId
    );
    setProdGov(prodGovVal);
    setProdDelegation(prodDelVal);
    setProdImagesText(p.images.join('\n'));
    setProdFeatured(!!p.featured);

    setProdSellerType(inferredSellerType);
    setShowOptionalSellerFields(Boolean(p.privateSellerInfo) && inferredSellerType !== 'citizen');
    setProdSellerName(p.privateSellerInfo?.sellerName || '');
    setProdSellerPhone(p.privateSellerInfo?.sellerPhone || '');
    setProdSellerGov(sellerGovVal);
    setProdSellerDelegation(sellerDelVal);
    setProdSellerApproxAddress(p.privateSellerInfo?.approximateAddress || '');
    setProdSellerApproved(
      p.privateSellerInfo ? Boolean(p.privateSellerInfo.approvedForListing) : inferredSellerType !== 'citizen'
    );
    setProdSellerRegisteredAt(p.privateSellerInfo?.registeredAt || today);
    setProdSellerLastConfirmedAt(p.privateSellerInfo?.lastAvailabilityConfirmedAt || today);

    setProdCondition(p.condition || 'new');
    setProdPriceNegotiable(Boolean(p.priceNegotiable));
    setProdAvailabilityStatus(
      p.availabilityStatus || (p.stock > 0 ? 'available' : 'out_of_stock')
    );
    setProdInventoryLocation(
      p.inventoryLocation ||
        (inferredSellerType === 'citizen' ? 'original_seller' : 'niapolor_warehouse')
    );
    setProdRequiresSellerConfirmation(
      typeof p.requiresSellerConfirmation === 'boolean'
        ? p.requiresSellerConfirmation
        : inferredSellerType === 'citizen'
    );
    setProdSellerConfirmedQty(
      (p.sellerConfirmedQuantity !== undefined ? p.sellerConfirmedQuantity : p.stock).toString()
    );

    setProdDeliveryAvailable(
      p.deliveryInfo ? p.deliveryInfo.deliveryAvailable : true
    );
    setProdDirectPickupAvailable(
      p.deliveryInfo ? p.deliveryInfo.directPickupAvailable : false
    );
    setProdDeliveryCost(
      p.deliveryInfo?.deliveryCost !== undefined ? p.deliveryInfo.deliveryCost.toString() : ''
    );
    setProdPrepDays(
      (p.deliveryInfo?.preparationTimeDays ?? p.deliveryTimeDays ?? 2).toString()
    );
    setProdDeliveryHandledBy(
      p.deliveryInfo?.deliveryHandledBy ||
        (inferredSellerType === 'citizen' ? 'seller_coordinated' : 'niapolor')
    );

    setProdImgDomStatus({});
    setProdImgInspections({});
    setProdImgUploadProgress(0);
    setProdImgUploadStage('idle');
    setProdImgUploadFileName('');
    setProdImgUploadError('');
    setProdImgUploadInfo(null);
    setShowAddProdModal(true);
  };

  // Handlers for Categories
  const openAddCategoryModal = (defaultParentId = '') => {
    setEditingCategoryId(null);
    setCatId('');
    setCatLabel('');
    setCatLabelFr('');
    setCatLabelEn('');
    setCatParentId(defaultParentId);
    const siblings = categories.filter(
      (c) => c.id !== 'all' && (c.parentId || '') === defaultParentId
    );
    setCatOrder(String(siblings.length + 1));
    setCatVisible(true);
    setCatIcon('📦');
    setCatDesc('');
    setCatImageUrl('');
    setCatImgUploadProgress(0);
    setCatImgUploadError('');
    setCatImgDomError(false);
    setEntityModalError('');
    setShowAddCategoryModal(true);
  };

  const openEditCategoryModal = (cat: CategoryItem) => {
    setEditingCategoryId(cat.id);
    setCatId(cat.id);
    setCatLabel(cat.labels?.ar || cat.label);
    setCatLabelFr(cat.labels?.fr || resolveCategoryLabel(cat, 'fr'));
    setCatLabelEn(cat.labels?.en || resolveCategoryLabel(cat, 'en'));
    setCatParentId(cat.parentId || '');
    setCatOrder(typeof cat.order === 'number' ? String(cat.order) : '');
    setCatVisible(cat.visible !== false);
    setCatIcon(cat.icon || '📦');
    setCatDesc(cat.desc || '');
    setCatImageUrl(cat.imageUrl || '');
    setCatImgUploadProgress(0);
    setCatImgUploadError('');
    setCatImgDomError(false);
    setEntityModalError('');
    setShowAddCategoryModal(true);
  };

  const handleToggleCategoryVisible = async (cat: CategoryItem) => {
    setCatActionNotice('');
    const nextVisible = cat.visible === false ? true : false;
    const res = await updateCategory(cat.id, { visible: nextVisible });
    if (!res.ok) {
      setCatActionNotice(res.error || 'تعذر تحديث حالة إظهار القسم.');
    }
  };

  const handleMoveCategoryOrder = async (cat: CategoryItem, direction: -1 | 1) => {
    setCatActionNotice('');
    const parentKey = cat.parentId || '';
    const siblings = sortCategories(
      categories.filter((c) => c.id !== 'all' && (c.parentId || '') === parentKey)
    );
    const idx = siblings.findIndex((s) => s.id === cat.id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
    const reordered = siblings.slice();
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    const orderMap = new Map<string, number>();
    reordered.forEach((item, i) => orderMap.set(item.id, i + 1));
    const nextAll = categories.map((c) =>
      orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c
    );
    const res = await saveCategories(nextAll);
    if (!res.ok) {
      setCatActionNotice(res.error || 'تعذر حفظ الترتيب الجديد للأقسام.');
    }
  };

  const handleSyncMarketplaceCategories = async () => {
    if (catSyncing) return;
    setCatSyncing(true);
    setCatActionNotice('');
    const res = await syncMarketplaceCategories();
    setCatSyncing(false);
    if (!res.ok) {
      setCatActionNotice(res.error || 'تعذر إضافة الأقسام القياسية إلى قاعدة البيانات.');
      return;
    }
    if (res.addedCount === 0) {
      setCatActionNotice('جميع الأقسام الرئيسية والفرعية القياسية موجودة مسبقاً دون أي تكرار.');
    } else {
      setCatActionNotice(
        `تمت إضافة ${res.addedMainCount} قسم رئيسي و${res.addedSubCount} قسم فرعي بنجاح مع الحفاظ على جميع بياناتك الحالية.`
      );
    }
  };

  const closeCategoryModal = () => {
    if (entitySaving || catImgUploading) return;
    setEntityModalError('');
    setCatImgUploadError('');
    setCatImgDomError(false);
    setEditingCategoryId(null);
    setShowAddCategoryModal(false);
  };

  const handleCategoryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setEntityModalError('');
    setCatImgUploadError('');
    setCatImgDomError(false);
    setCatImgUploading(true);
    setCatImgUploadProgress(2);

    try {
      const uploaded = await uploadProductImageToCloud(file, {
        onProgress: (pct) => {
          setCatImgUploadProgress(pct);
        },
      });
      setCatImageUrl(uploaded.url);
      setCatImgUploadProgress(100);
    } catch (err: any) {
      const msg = err?.message || 'فشل رفع صورة القسم إلى التخزين السحابي الدائم.';
      setCatImgUploadProgress(0);
      setCatImgUploadError(msg);
    } finally {
      setCatImgUploading(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catLabel.trim()) return;
    if (catImgUploading) {
      setEntityModalError('يرجى انتظار اكتمال رفع صورة القسم أولاً.');
      return;
    }

    let cleanImageUrl = catImageUrl.trim();
    if (cleanImageUrl) {
      const norm = normalizeProductImageUrl(cleanImageUrl);
      if (norm.issue) {
        setEntityModalError(norm.reason || 'رابط صورة القسم غير صالح. يرجى استخدام رابط صورة مباشر أو زر الرفع.');
        return;
      }
      if (catImgDomError) {
        setEntityModalError('تعذر تحميل صورة القسم من الرابط المدخل. استخدم رابط صورة مباشر صالح أو ارفع الصورة من جهازك.');
        return;
      }
      cleanImageUrl = norm.url || cleanImageUrl;
    }

    setEntitySaving(true);
    setEntityModalError('');

    const parsedOrder = catOrder.trim() !== '' ? Number(catOrder.trim()) : NaN;
    const cleanAr = catLabel.trim();
    const cleanFr = catLabelFr.trim();
    const cleanEn = catLabelEn.trim();
    const cleanParent =
      catParentId.trim() && catParentId.trim() !== editingCategoryId
        ? catParentId.trim()
        : undefined;

    const payload: Partial<Omit<CategoryItem, 'id'>> & { label: string } = {
      label: cleanAr,
      labels: {
        ar: cleanAr,
        fr: cleanFr || cleanAr,
        en: cleanEn || cleanAr,
      },
      icon: catIcon.trim() || '📦',
      desc: catDesc.trim() || undefined,
      imageUrl: cleanImageUrl || undefined,
      parentId: cleanParent,
      order: Number.isFinite(parsedOrder) ? Math.round(parsedOrder) : undefined,
      visible: catVisible,
    };

    const res = editingCategoryId
      ? await updateCategory(editingCategoryId, payload)
      : await addCategory({
          id: catId.trim()
            ? catId.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_')
            : `cat_${Date.now()}`,
          ...payload,
        });

    setEntitySaving(false);
    if (!res.ok) {
      setEntityModalError(res.error || 'تعذر حفظ القسم على الخادم الدائم.');
      return;
    }

    setShowAddCategoryModal(false);
    setEditingCategoryId(null);
    setCatId('');
    setCatLabel('');
    setCatLabelFr('');
    setCatLabelEn('');
    setCatParentId('');
    setCatOrder('');
    setCatVisible(true);
    setCatIcon('📦');
    setCatDesc('');
    setCatImageUrl('');
    setCatImgUploadProgress(0);
    setCatImgUploadError('');
    setCatImgDomError(false);
  };

  // Handlers for Partners
  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partnerName.trim() || !partnerPhone.trim()) return;
    if (!partnerAgreementAccepted) {
      setEntityModalError(getLegalConsentErrorMessage('ar', 'partner'));
      return;
    }

    setEntitySaving(true);
    setEntityModalError('');

    const res = await addCompany({
      name: partnerName.trim(),
      logo: partnerLogo.trim() || '/assets/images/niapolor-badge.webp',
      phone: partnerPhone.trim(),
      email: partnerEmail.trim() || 'contact@partner.tn',
      address: partnerAddress.trim() || 'المنطقة الصناعية',
      governorate: partnerGov,
      description: { ar: partnerDesc.trim() || partnerName, fr: partnerDesc.trim() || partnerName, en: partnerDesc.trim() || partnerName },
      legalMetadata: {
        legalForm: partnerLegalForm.trim() || undefined,
        rneNumber: partnerRneNumber.trim() || undefined,
        taxId: partnerTaxId.trim() || undefined,
        agreementAccepted: true,
        agreementVersion: siteSettings.legalProfile?.policyVersion || '2026.1',
        agreementAcceptedAt: new Date().toISOString(),
      },
    });

    setEntitySaving(false);
    if (!res.ok) {
      setEntityModalError(res.error || 'تعذر حفظ الشريك على الخادم الدائم.');
      return;
    }

    setShowAddPartnerModal(false);
    setPartnerName('');
    setPartnerPhone('');
    setPartnerEmail('');
    setPartnerAddress('');
    setPartnerDesc('');
    setPartnerLogo('');
    setPartnerLegalForm('');
    setPartnerRneNumber('');
    setPartnerTaxId('');
    setPartnerAgreementAccepted(false);
  };

  // Handlers for Banners
  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerTitle.trim()) return;

    setEntitySaving(true);
    setEntityModalError('');

    const res = await addBanner({
      tag: bannerTag.trim() || 'عروض حصرية',
      title: bannerTitle.trim(),
      subtitle: bannerSubtitle.trim() || 'توصيل سريع لكافة الـ24 ولاية والدفع عند المعاينة والاستلام',
      active: true,
      bgGradient: bannerGradient
    });

    setEntitySaving(false);
    if (!res.ok) {
      setEntityModalError(res.error || 'تعذر حفظ البانر على الخادم الدائم.');
      return;
    }

    setShowAddBannerModal(false);
    setBannerTitle('');
    setBannerSubtitle('');
  };

  // Handlers for Manual Order
  const handleSaveManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCustName.trim() || !manualCustPhone.trim() || !manualAmount) return;

    setEntitySaving(true);
    setEntityModalError('');

    const amt = parseFloat(manualAmount) || 0;
    const res = await addManualOrder({
      customerName: manualCustName.trim(),
      customerPhone: manualCustPhone.trim(),
      totalAmount: amt,
      subtotal: amt,
      shippingAddress: {
        id: `addr_${Date.now()}`,
        isDefault: true,
        fullName: manualCustName.trim(),
        phone: manualCustPhone.trim(),
        governorate: manualGov,
        delegation: manualCity.trim() || getDelegationsForGovernorate(manualGov)[0] || 'المدينة',
        city: manualCity.trim() || getDelegationsForGovernorate(manualGov)[0] || 'المدينة',
        street: 'طلب مباشر هاتفياً / واتساب'
      },
      notes: manualNotes.trim() || 'طلب هاتفي مباشر مسجل يدوياً'
    });

    setEntitySaving(false);
    if (!res.ok) {
      setEntityModalError(res.error || 'تعذر تسجيل الطلب اليدوي على الخادم الدائم.');
      return;
    }

    setShowAddManualOrderModal(false);
    setManualCustName('');
    setManualCustPhone('');
    setManualCity('');
    setManualAmount('');
    setManualNotes('');
  };

  // Execute Confirmed Delete (Only allowed on Step 2)
  const executeDelete = async () => {
    if (!deleteConfirmModal.id || deleteConfirmModal.step !== 2) return;

    setDeleteBusy(true);
    setDeleteError('');
    setDeleteSuccessSummary(null);

    const targetTitle = deleteConfirmModal.title;
    let res: Awaited<ReturnType<typeof deleteProduct>> = { ok: false, error: 'نوع عنصر غير معروف.' };
    if (deleteConfirmModal.type === 'product') {
      res = await deleteProduct(deleteConfirmModal.id);
    } else if (deleteConfirmModal.type === 'category') {
      res = await deleteCategory(deleteConfirmModal.id);
    } else if (deleteConfirmModal.type === 'partner') {
      res = await deleteCompany(deleteConfirmModal.id);
    } else if (deleteConfirmModal.type === 'banner') {
      res = await deleteBanner(deleteConfirmModal.id);
    } else if (deleteConfirmModal.type === 'order') {
      res = await deleteOrder(deleteConfirmModal.id);
    }

    setDeleteBusy(false);
    if (!res.ok) {
      setDeleteError(res.error || 'تعذر تنفيذ الحذف النهائي على الخادم الدائم.');
      return;
    }

    const details: string[] = [];
    if (res.verified) {
      details.push('تم التحقق من المسح النهائي من قاعدة البيانات على الخادم.');
    }
    if ((res.deletedMediaFiles?.length || 0) > 0) {
      details.push(`تم حذف ${res.deletedMediaFiles!.length} ملف صورة مرتبط نهائياً من التخزين السحابي/الخادم.`);
    }
    if ((res.skippedSharedMediaFiles?.length || 0) > 0) {
      details.push(`تم الإبقاء على ${res.skippedSharedMediaFiles!.length} ملف صورة لأنها مستخدمة في عناصر أو طلبات أخرى.`);
    }
    if ((res.cleanedDependencies?.length || 0) > 0) {
      details.push(`تنظيف الروابط والبيانات التابعة: ${res.cleanedDependencies!.join('، ')}.`);
    }

    const notes = [res.retainedLegalRecordsNote, res.backupRetentionNote].filter(
      (n): n is string => Boolean(n)
    );

    setDeleteSuccessSummary({
      title: `تم تنفيذ الحذف النهائي لـ «${targetTitle}»`,
      details,
      notes,
    });
    setDeleteConfirmModal({ isOpen: false, step: 1, type: 'product', id: '', title: '' });
  };

  // Export CSV
  const exportOrdersCSV = () => {
    const headers = ['Tracking', 'Customer', 'Phone', 'Governorate', 'Delegation', 'Street', 'Total_TND', 'Status', 'Date'];
    const rows = orders.map(o => [
      o.trackingNumber,
      `"${o.customerName}"`,
      `"${o.customerPhone}"`,
      o.shippingAddress?.governorate || '',
      `"${o.shippingAddress?.delegation || o.shippingAddress?.city || ''}"`,
      `"${o.shippingAddress?.street || ''}"`,
      o.totalAmount.toFixed(3),
      o.status,
      o.createdAt
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `echox_orders_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filtered lists
  const filteredProducts = products.filter(p => {
    const q = prodSearch.trim().toLowerCase();
    if (!q) return true;
    const govNameAr = getGovernorateName(p.governorate, 'ar').toLowerCase();
    const govNameFr = getGovernorateName(p.governorate, 'fr').toLowerCase();
    return (
      p.name.ar.toLowerCase().includes(q) ||
      p.name.fr.toLowerCase().includes(q) ||
      p.companyName.toLowerCase().includes(q) ||
      p.governorate.toLowerCase().includes(q) ||
      govNameAr.includes(q) ||
      govNameFr.includes(q) ||
      (p.delegation && p.delegation.toLowerCase().includes(q)) ||
      (p.privateSellerInfo?.sellerName && p.privateSellerInfo.sellerName.toLowerCase().includes(q)) ||
      (p.privateSellerInfo?.sellerPhone && p.privateSellerInfo.sellerPhone.toLowerCase().includes(q))
    );
  });

  const filteredOrders = orders.filter(o => {
    const q = orderSearch.trim().toLowerCase();
    const matchSearch = !q ||
      o.trackingNumber.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.customerPhone.includes(q) ||
      (o.paymentReference && o.paymentReference.toLowerCase().includes(q)) ||
      o.items.some(item =>
        (item.productName.ar && item.productName.ar.toLowerCase().includes(q)) ||
        (item.productName.fr && item.productName.fr.toLowerCase().includes(q)) ||
        (item.productGovernorate && item.productGovernorate.toLowerCase().includes(q)) ||
        (item.privateSellerSnapshot?.sellerName && item.privateSellerSnapshot.sellerName.toLowerCase().includes(q)) ||
        (item.privateSellerSnapshot?.sellerPhone && item.privateSellerSnapshot.sellerPhone.includes(q))
      );
    const matchStatus = orderStatusFilter === 'all' || o.status === orderStatusFilter;
    const matchPayment = orderPaymentFilter === 'all' || o.paymentStatus === orderPaymentFilter;
    return matchSearch && matchStatus && matchPayment;
  });

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-5 animate-fadeIn select-none text-[#111113] dark:text-[#F7F6F3]">
      
      {/* 1. Header Card with Sovereign Credentials and Logout */}
      <div className="bg-[#0B0B0D] rounded-3xl p-4 sm:p-6 text-[#F7F6F3] flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xl border border-[#23232A]">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#141418] border border-[#FF6B00]/40 text-white flex items-center justify-center font-black text-xl shadow-lg shrink-0">
            <img
              src="/assets/images/niapolor-emblem.webp"
              alt="NIAPOLOR"
              className="w-8 h-8 object-contain"
            />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-[#F7F6F3] leading-tight">
                لوحة الإعدادات الشاملة — مركز التحكم
              </h1>
              <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                <span>جلسة مشفرة نشطة</span>
              </span>
            </div>
            <p className="text-xs text-[#8E8980] mt-0.5">
              الحساب المعتمد: <strong className="text-[#F7F6F3]">{ownerSettings.loginEmail}</strong> • الهاتف: <strong className="text-[#F7F6F3] font-mono">{ownerSettings.primaryPhone}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            عرض المتجر
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3.5 py-2 rounded-xl bg-red-600/80 hover:bg-red-600 text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>

      {/* 2. Top Summary KPI Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980]">إجمالي المبيعات</span>
            <span className="w-7 h-7 rounded-xl bg-[#FF6B00]/10 text-[#FF6B00] flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2">
            <span className="text-lg sm:text-2xl font-black text-[#FF6B00] font-mono block leading-none">
              {totalSales.toFixed(3)}
            </span>
            <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-bold mt-1 block">دينار تونسي</span>
          </div>
        </div>

        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980]">إجمالي الطلبات</span>
            <span className="w-7 h-7 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <ShoppingBag className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2">
            <span className="text-lg sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3] font-mono block leading-none">
              {totalOrdersCount}
            </span>
            <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-bold mt-1 block">طلب مسجل بالمتجر</span>
          </div>
        </div>

        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980]">المنتجات المعروضة</span>
            <span className="w-7 h-7 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <Package className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2">
            <span className="text-lg sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3] font-mono block leading-none">
              {products.length}
            </span>
            <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-bold mt-1 block">منتج متاح للشراء</span>
          </div>
        </div>

        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-2xl sm:rounded-3xl p-3.5 sm:p-4 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980]">الشركاء والعلامات</span>
            <span className="w-7 h-7 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
              <Building2 className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2">
            <span className="text-lg sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3] font-mono block leading-none">
              {companies.length}
            </span>
            <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-bold mt-1 block">شريك وموزع معتمد</span>
          </div>
        </div>
      </div>

      {/* 3. Google Play Horizontal Tab Chips Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none snap-x border-b border-[#E6E2D8] dark:border-[#23232A]">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'overview'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
          <span>نظرة عامة</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('homepage_sections')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'homepage_sections'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>أقسام الصفحة الرئيسية</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('site_config')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'site_config'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span>إعدادات الموقع الشاملة</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('notifications')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'notifications'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <BellRing className="w-3.5 h-3.5" />
          <span>الإشعارات والتنبيهات</span>
          {notifUnreadCount > 0 && (
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black font-mono ${
              activeTab === 'notifications' ? 'bg-white text-[#FF6B00]' : 'bg-red-600 text-white'
            }`}>
              {notifUnreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payment_management')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'payment_management'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>{t.payments.sectionTitle}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('owner_security_center')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'owner_security_center'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{t.ownerSecurityCenter.tabLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('account_security')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'account_security'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>إعدادات الحساب والأمان</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('secret_control_room')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'secret_control_room'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>غرفة التحكم والاستعادة</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('footer_info')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'footer_info'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>تذييل وتفاصيل المتجر</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('legal_compliance')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'legal_compliance'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          <span>الامتثال القانوني والخصوصية</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('products')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'products'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span>إدارة المنتجات ({products.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('categories')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'categories'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          <span>إدارة التصنيفات ({categories.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('partners')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'partners'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>الشركاء والعلامات ({companies.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('banners')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'banners'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>العروض والبانرات ({banners.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'orders'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>الطلبات والمبيعات ({orders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('support_chat')}
          className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            activeTab === 'support_chat'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>شات الدعم المباشر</span>
        </button>
      </div>

      {/* Live Incoming Control Room Alert Banner */}
      {liveNotifBanner && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold shadow-xs ${
            liveNotifBanner.severity === 'critical'
              ? 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-500/40 text-red-800 dark:text-red-300'
              : 'bg-[#FF6B00]/10 border-[#FF6B00]/30 text-[#111113] dark:text-[#F7F6F3]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <BellRing className="w-4 h-4 text-[#FF6B00] shrink-0" />
            <div>
              <div className="font-black">{liveNotifBanner.title}</div>
              <div className="text-[11px] opacity-85">{liveNotifBanner.body}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('notifications');
                setLiveNotifBanner(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-[#FF6B00] text-white text-[11px] font-bold cursor-pointer"
            >
              عرض التنبيهات
            </button>
            <button
              type="button"
              onClick={() => setLiveNotifBanner(null)}
              className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              aria-label="Dismiss notification banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {tabActionError && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{tabActionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setTabActionError('')}
            className="text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {deleteSuccessSummary && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-black text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{deleteSuccessSummary.title}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteSuccessSummary(null)}
              className="text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {deleteSuccessSummary.details.length > 0 && (
            <ul className="list-disc list-inside text-[11px] text-emerald-800 dark:text-emerald-200 space-y-0.5">
              {deleteSuccessSummary.details.map((d, idx) => (
                <li key={idx}>{d}</li>
              ))}
            </ul>
          )}
          {deleteSuccessSummary.notes.length > 0 && (
            <p className="text-[10px] text-[#5A5854] dark:text-[#B5B0A8] pt-1 border-t border-emerald-500/20">
              {deleteSuccessSummary.notes.join(' — ')}
            </p>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* 4. Tab Content Router */}
      {/* ========================================================= */}

      {/* Tab 1: Overview */}
      {activeTab === 'overview' && (() => {
        const effPersist = persistenceStatus || securityStatusInfo?.persistence;
        const persistLabel = effPersist?.provider === 'firestore'
          ? 'Google Cloud Firestore الدائم'
          : effPersist?.provider === 'upstash-redis'
          ? 'Upstash Redis السحابي الدائم'
          : effPersist?.provider === 'persistent-disk'
          ? 'قرص دائم على الخادم (DATA_DIR)'
          : effPersist?.provider === 'ephemeral-railway-disk'
          ? 'تحذير: خادم Railway بدون قاعدة تخزين دائمة'
          : effPersist?.provider === 'ephemeral-render-disk'
          ? 'تحذير: الخادم السحابي بدون قاعدة تخزين دائمة'
          : 'تخزين محلي';
        return (
        <div className="space-y-4">
          {effPersist && (
            <div
              className={`p-4 rounded-3xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                effPersist.durable
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <Database className={`w-5 h-5 shrink-0 mt-0.5 ${effPersist.durable ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`} />
                <div className="space-y-0.5 text-xs">
                  <div className="font-black">حالة التخزين الدائم على الخادم: {persistLabel}</div>
                  <p className="text-[11px] opacity-90 leading-relaxed">
                    {effPersist.durable
                      ? 'جميع التعديلات (كلمات المرور، الشيفرات، الهاتف، المنتجات والطلبات) تُكتب وتُقرأ من مصدر دائم ولا تضيع عند إعادة تشغيل الخادم.'
                      : 'خادم Railway يعمل حالياً على قرص مؤقت بدون قاعدة سحابية أو Volume دائم، ولذلك يرفض الخادم أي تعديلات وهمية. أضف FIREBASE_SERVICE_ACCOUNT_JSON أو UPSTASH_REDIS_REST_URL و UPSTASH_REDIS_REST_TOKEN أو DATA_DIR (مع Railway Volume) في إعدادات Railway.'}
                  </p>
                  {effPersist.lastCloudError && (
                    <p className="text-[11px] font-bold text-red-600 dark:text-red-400">
                      آخر خطأ سحابي: {effPersist.lastCloudError}
                    </p>
                  )}
                </div>
              </div>
              {effPersist.lastCloudWriteAt && (
                <span className="text-[10px] font-mono shrink-0 opacity-80">
                  آخر حفظ مؤكد: {new Date(effPersist.lastCloudWriteAt).toLocaleString('ar-TN')}
                </span>
              )}
            </div>
          )}

          <div className="p-4 sm:p-6 bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <h3 className="text-sm font-black flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FF6B00]" />
              <span>إجراءات سريعة ومختصرة للوحة التحكم</span>
            </h3>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setShowAddProdModal(true)}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <Package className="w-5 h-5 text-[#FF6B00] mb-1.5" />
                <span className="text-xs font-bold block">+ إضافة منتج</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">إدراج معدة أو قطعة غيار</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAddManualOrderModal(true)}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <ShoppingBag className="w-5 h-5 text-emerald-500 mb-1.5" />
                <span className="text-xs font-bold block">+ تسجيل طلب يدوي</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">للطلبات الواردة هاتفياً</span>
              </button>

              <button
                type="button"
                onClick={() => openAddCategoryModal('')}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <Tag className="w-5 h-5 text-blue-500 mb-1.5" />
                <span className="text-xs font-bold block">+ إضافة قسم جديد</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">يحدث شريط التصنيفات فوراً</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAddPartnerModal(true)}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <Building2 className="w-5 h-5 text-purple-500 mb-1.5" />
                <span className="text-xs font-bold block">+ إضافة شريك</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">علامة تجارية أو موزع</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAddBannerModal(true)}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <Sparkles className="w-5 h-5 text-amber-500 mb-1.5" />
                <span className="text-xs font-bold block">+ إضافة بانر</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">عروض وتخفيضات المتجر</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('footer_info')}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <FileText className="w-5 h-5 text-blue-500 mb-1.5" />
                <span className="text-xs font-bold block">تذييل وتفاصيل المتجر</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">الوصف، الهاتف، العنوان</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('account_security')}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <KeyRound className="w-5 h-5 text-red-500 mb-1.5" />
                <span className="text-xs font-bold block">إعدادات الأمان</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">تعديل الإيميل والرمز</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('payment_management')}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <CreditCard className="w-5 h-5 text-[#FF6B00] mb-1.5" />
                <span className="text-xs font-bold block">{t.payments.sectionTitle}</span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">البنك، البوابات، البائعين</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                className="p-3 bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00] text-start transition-all cursor-pointer"
              >
                <BellRing className="w-5 h-5 text-[#FF6B00] mb-1.5" />
                <span className="text-xs font-bold block">
                  إشعارات الهاتف والتنبيهات {notifUnreadCount > 0 ? `(${notifUnreadCount})` : ''}
                </span>
                <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">الطلبات، الاختراق، نشاط التحكم</span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Tab 1.2: Control Room Mobile Notifications Center */}
      {activeTab === 'notifications' && (
        <NotificationsCenterTab
          vapidPublicKey={vapidPublicKey}
          unreadCount={notifUnreadCount}
          events={notifEvents}
          subscriptionsCount={notifSubscriptionsCount}
          subscriptions={notifSubscriptions}
          settings={notifSettings}
          loading={notifsLoading}
          onRefresh={() => syncAdminNotifications(true)}
          onEventsUpdated={(patch) => {
            if (patch.events !== undefined) setNotifEvents(patch.events);
            if (patch.unreadCount !== undefined) setNotifUnreadCount(patch.unreadCount);
            if (patch.settings !== undefined) setNotifSettings(patch.settings);
            if (patch.subscriptionsCount !== undefined) setNotifSubscriptionsCount(patch.subscriptionsCount);
          }}
        />
      )}

      {/* Tab 1.5: Comprehensive Payment Management Center */}
      {activeTab === 'payment_management' && <PaymentManagementTab />}

      {activeTab === 'owner_security_center' && (
        <OwnerSecurityCenter onNavigateToCredentials={() => setActiveTab('account_security')} />
      )}

      {/* Tab 2: Account & Security */}
      {activeTab === 'account_security' && (() => {
        const effPersist = persistenceStatus || securityStatusInfo?.persistence;
        return (
        <div className="space-y-4">
          {effPersist && (
            <div
              className={`p-4 rounded-3xl border space-y-1.5 ${
                effPersist.durable
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-black">
                  <Database className="w-4 h-4 shrink-0" />
                  <span>
                    مستودع التخزين الفعلي للإعدادات والشيفرات: <strong className="font-mono">{effPersist.provider}</strong>
                  </span>
                </div>
                <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                  effPersist.durable ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                }`}>
                  {effPersist.durable ? 'دائم ومؤكد ✓' : 'غير دائم (يرفض الحفظ الوهمي)'}
                </span>
              </div>
              <p className="text-[11px] opacity-90 leading-relaxed">
                {effPersist.durable
                  ? 'أي تعديل على البريد أو الهاتف أو رمز الوصول أو PIN يُكتب مباشرة إلى القاعدة الدائمة ويُحفظ بـ Argon2id قبل تأكيد النجاح.'
                  : 'تنبيه هام: خادم Railway لا يملك حالياً متغيرات قاعدة دائمة (FIREBASE_SERVICE_ACCOUNT_JSON أو UPSTASH_REDIS_REST_URL أو DATA_DIR مع Volume)، لذا سترفض عمليات الحفظ برمز 503 بدلاً من إظهار حفظ مؤقت يزول عند إعادة التشغيل.'}
              </p>
              {effPersist.lastCloudError && (
                <p className="text-[11px] font-bold text-red-600 dark:text-red-400">
                  تفاصيل آخر خطأ تخزين: {effPersist.lastCloudError}
                </p>
              )}
            </div>
          )}

          {/* Card 1: Email & Phone Settings */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-4 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <KeyRound className="w-4 h-4 text-[#FF6B00]" />
              <h3 className="text-sm font-black">بيانات الاعتماد السيادية لمركز التحكم</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Form 1: Modify Owner Email */}
              <form onSubmit={handleSaveEmail} className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] space-y-3">
                <label className="text-xs font-bold block">
                  البريد الإلكتروني المعتمد لمركز التحكم (Gmail):
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#8E8980] absolute right-3 top-3" />
                  <input
                    type="email"
                    value={editOwnerEmail}
                    onChange={e => setEditOwnerEmail(e.target.value)}
                    dir="ltr"
                    required
                    placeholder="example@gmail.com"
                    className="w-full text-xs py-2.5 pr-9 pl-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] font-mono focus:border-[#FF6B00] outline-none"
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="submit"
                    disabled={emailSaving}
                    className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 active:scale-95"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{emailSaving ? 'جارٍ الحفظ على الخادم...' : 'حفظ وتأكيد البريد'}</span>
                  </button>
                  {emailSavedSuccess && (
                    <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>تم الحفظ على الخادم ✓</span>
                    </span>
                  )}
                </div>
                {emailSaveError && (
                  <p className="text-[11px] font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{emailSaveError}</span>
                  </p>
                )}
              </form>

              {/* Form 2: Modify Sovereign Phone */}
              <form onSubmit={handleSavePhone} className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#32323C] space-y-3">
                <label className="text-xs font-bold block">
                  رقم الهاتف السيادي المعتمد:
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#8E8980] absolute right-3 top-3" />
                  <input
                    type="text"
                    value={editOwnerPhone}
                    onChange={e => setEditOwnerPhone(e.target.value)}
                    dir="ltr"
                    required
                    placeholder="+21621511162"
                    className="w-full text-xs py-2.5 pr-9 pl-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] font-mono focus:border-[#FF6B00] outline-none"
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="submit"
                    disabled={phoneSaving}
                    className="px-4 py-2 rounded-xl bg-[#111113] dark:bg-[#32323C] hover:bg-[#FF6B00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 active:scale-95"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{phoneSaving ? 'جارٍ الحفظ على الخادم...' : 'حفظ فوري للهاتف'}</span>
                  </button>
                  {phoneSavedSuccess && (
                    <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>تم التحديث الدائم ✓</span>
                    </span>
                  )}
                </div>
                {phoneSaveError && (
                  <p className="text-[11px] font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{phoneSaveError}</span>
                  </p>
                )}
              </form>

            </div>
          </div>

          {/* Card 2: إدارة رمز الوصول السري (Access Code Management) */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-4 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A] gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#FF6B00]" />
                <div>
                  <h3 className="text-sm font-black">إدارة رمز الوصول السري (Access Code Management)</h3>
                  <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                    الرمز السري المكتوب في شريط البحث لاستدعاء بوابة PIN (يتم التحقق منه وتحديثه حصرياً على الخادم)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 self-start sm:self-auto">
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                  Argon2id Server-Side
                </span>
              </div>
            </div>

            <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-3 text-xs text-amber-700 dark:text-amber-400 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="leading-relaxed text-[11px]">
                <strong>حماية قصوى:</strong> لا يتم حفظ رمز الوصول كنص صريح في أي ملف أمامي أو متصفح. يتم تشفيره فورياً ببصمة Argon2id خادمية مع Salt فريد. يمكنك تغيير الرمز هنا ويصبح فعالاً فوراً بدون تعديل الأكواد أو إعادة النشر.
              </div>
            </div>

            <form onSubmit={handleUpdateAccessCode} className="space-y-4">
              {accessCodeStep === 1 ? (
                <div className="space-y-3 bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#32323C]">
                  <label className="text-xs font-bold block">
                    الخطوة 1: أدخل رمز الوصول الحالي أو رمز PIN للتحقق من هويتك:
                  </label>
                  <input
                    type="password"
                    value={accessCodeCurrent}
                    onChange={e => setAccessCodeCurrent(e.target.value)}
                    placeholder="رمز الوصول الحالي أو الـ PIN..."
                    required
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] font-mono"
                  />
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="submit"
                      disabled={accessCodeLoading}
                      className="px-4 py-2 rounded-xl bg-[#111113] dark:bg-[#32323C] hover:bg-[#FF6B00] text-white text-xs font-bold cursor-pointer transition active:scale-95"
                    >
                      {accessCodeLoading ? 'جارٍ التحقق...' : 'التحقق والمتابعة للرمز الجديد ←'}
                    </button>
                    <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">حماية ضد التخمين (Rate Limiting)</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#32323C]">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold block">
                        الخطوة 2: أدخل رمز الوصول الجديد المطلوب:
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowAccessCodePlain(!showAccessCodePlain)}
                        className="text-[11px] text-[#FF6B00] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        {showAccessCodePlain ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{showAccessCodePlain ? 'إخفاء' : 'إظهار'}</span>
                      </button>
                    </div>
                    <input
                      type={showAccessCodePlain ? 'text' : 'password'}
                      value={accessCodeNew}
                      onChange={e => setAccessCodeNew(e.target.value)}
                      placeholder="مثال: #niapolor_admin_2026 أو أي كلمة سرية..."
                      required
                      className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] font-mono"
                    />
                    {accessCodeNew.length > 0 && (
                      <div className="flex items-center gap-2 pt-1">
                        <div className="h-1.5 flex-1 bg-[#EBE7DF] dark:bg-[#23232A] rounded-full overflow-hidden">
                          <div 
                            className={`h-full transition-all duration-300 ${
                              accessCodeNew.length >= 8 ? 'w-full bg-emerald-500' : accessCodeNew.length >= 5 ? 'w-2/3 bg-amber-500' : 'w-1/3 bg-red-500'
                            }`}
                          />
                        </div>
                        <span className="text-[10px] font-bold text-[#7A756D] dark:text-[#8E8980]">
                          {accessCodeNew.length >= 8 ? 'قوة الرمز: ممتازة' : accessCodeNew.length >= 5 ? 'قوة الرمز: متوسطة' : 'قصير'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      تأكيد رمز الوصول الجديد:
                    </label>
                    <input
                      type="password"
                      value={accessCodeConfirm}
                      onChange={e => setAccessCodeConfirm(e.target.value)}
                      placeholder="أعد إدخال رمز الوصول للتأكيد..."
                      required
                      className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] font-mono"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="submit"
                      disabled={accessCodeLoading}
                      className="px-5 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition active:scale-95"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{accessCodeLoading ? 'جارٍ التشفير والحفظ...' : 'حفظ وتشفير رمز الوصول بـ Argon2id'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccessCodeStep(1)}
                      className="px-3 py-2 rounded-xl text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {accessCodeSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-xs text-emerald-600 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{accessCodeSuccess}</span>
                </div>
              )}

              {accessCodeError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-2xl text-xs text-red-600 font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{accessCodeError}</span>
                </div>
              )}
            </form>
          </div>

          {/* Card 3: إدارة رمز PIN (PIN Management) */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-4 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A] gap-2">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#FF6B00]" />
                <div>
                  <h3 className="text-sm font-black">إدارة رمز الـ PIN (NIAPOLOR VAULT PIN)</h3>
                  <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                    الرمز الرقمي المكون من 6 أرقام والمطلوب لفتح مركز التحكم بعد رمز الوصول
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 self-start sm:self-auto">
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20">
                  Argon2id (6-Digits)
                </span>
              </div>
            </div>

            <form onSubmit={handleUpdatePin} className="space-y-4">
              {pinStep === 1 ? (
                <div className="space-y-3 bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A]">
                  <label className="text-xs font-bold block">
                    الخطوة 1: أدخل رمز الـ PIN الحالي للمتابعة:
                  </label>
                  <input
                    type="password"
                    maxLength={6}
                    value={pinCurrent}
                    onChange={e => setPinCurrent(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••••"
                    required
                    className="w-full text-center tracking-[0.5em] text-base py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] font-mono"
                  />
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="submit"
                      disabled={pinLoading}
                      className="px-4 py-2 rounded-xl bg-[#111113] dark:bg-[#23232A] hover:bg-[#FF6B00] dark:hover:bg-[#FF6B00] text-white text-xs font-bold cursor-pointer transition active:scale-95"
                    >
                      {pinLoading ? 'جارٍ التحقق...' : 'التحقق والمتابعة للـ PIN الجديد ←'}
                    </button>
                    <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">ميزة الحظر التلقائي عند 5 محاولات خاطئة</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A]">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      الخطوة 2: أدخل رمز الـ PIN الجديد (6 أرقام رقمية):
                    </label>
                    <input
                      type="password"
                      maxLength={6}
                      value={pinNew}
                      onChange={e => setPinNew(e.target.value.replace(/\D/g, ''))}
                      placeholder="6 أرقام جديدة..."
                      required
                      className="w-full text-center tracking-[0.5em] text-base py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      تأكيد رمز الـ PIN الجديد:
                    </label>
                    <input
                      type="password"
                      maxLength={6}
                      value={pinConfirm}
                      onChange={e => setPinConfirm(e.target.value.replace(/\D/g, ''))}
                      placeholder="أعد إدخال الـ PIN للتأكيد..."
                      required
                      className="w-full text-center tracking-[0.5em] text-base py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] font-mono"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="submit"
                      disabled={pinLoading}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition active:scale-95"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{pinLoading ? 'جارٍ التشفير والحفظ...' : 'حفظ وتشفير بصمة PIN الجديدة'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinStep(1)}
                      className="px-3 py-2 rounded-xl text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {pinSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-xs text-emerald-600 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{pinSuccess}</span>
                </div>
              )}

              {pinError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-2xl text-xs text-red-600 font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{pinError}</span>
                </div>
              )}
            </form>
          </div>

          {/* Card 4: إدارة الجلسات والأجهزة (Session Management) */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-4 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A] gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-[#FF6B00]" />
                <div>
                  <h3 className="text-sm font-black">إدارة الجلسات والأجهزة الموثوقة (Session Management)</h3>
                  <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                    مراقبة الجلسات المفتوحة مع توقيع خادمي HMAC-SHA256 وإمكانية إنهاء الجلسات فوراً
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRevokeAllSessions}
                  disabled={sessionsLoading}
                  className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 border border-red-500/30 text-xs font-bold cursor-pointer transition active:scale-95 flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{sessionsLoading ? 'جارٍ الإنهاء...' : 'تسجيل الخروج من كافة الأجهزة'}</span>
                </button>
              </div>
            </div>

            {sessionsMessage && (
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-xs text-emerald-600 font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{sessionsMessage}</span>
              </div>
            )}

            <div className="space-y-2">
              {activeSessionsList.length > 0 ? (
                activeSessionsList.map((sess, idx) => (
                  <div key={idx} className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] flex items-center justify-between text-xs">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-[#FF6B00]/10 flex items-center justify-center text-[#FF6B00]">
                        <Smartphone className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 font-mono font-bold text-[#111113] dark:text-[#F7F6F3]">
                          <span>{sess.id}</span>
                          {sess.isCurrent && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500 text-white font-sans font-bold">
                              الجلسة الحالية
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#7A756D] dark:text-[#8E8980] flex items-center gap-2 mt-0.5">
                          <span>IP: {sess.ip}</span>
                          <span>•</span>
                          <span className="truncate max-w-[200px]">{sess.userAgent}</span>
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-[#7A756D] dark:text-[#8E8980]">
                      {new Date(sess.createdAt).toLocaleTimeString('ar-TN')}
                    </span>
                  </div>
                ))
              ) : sessionsUnauthorized ? (
                <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-center space-y-2.5">
                  <p className="text-xs font-bold text-red-600">
                    جلسة الخادم منتهية أو أُعيد تشغيل الخادم — يلزم تأكيد رمز الـ PIN لتنشيط الحفظ والتعديل.
                  </p>
                  <button
                    type="button"
                    onClick={() => notifySessionExpired()}
                    className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold cursor-pointer transition active:scale-95"
                  >
                    تأكيد رمز الـ PIN وتجديد الجلسة الآن
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] text-center text-xs text-[#7A756D] dark:text-[#8E8980]">
                  جلسة المتصفح الحالية نشطة ومؤمنة بتوقيع خادمي مشفر.
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#E6E2D8] dark:border-[#23232A] text-[11px] text-[#7A756D] dark:text-[#8E8980]">
              <span>محرك التشفير النشط: <strong>Argon2id (Memory-Hard v=19)</strong></span>
              <span>توقيع الكوكيز: <strong>HMAC-SHA256 HttpOnly</strong></span>
            </div>
          </div>

        </div>
        );
      })()}

      {/* Tab: Secret Control Room & Recovery (غرفة التحكم السرية والحماية والاستعادة) */}
      {activeTab === 'secret_control_room' && (
        <SecretControlRoom
          onCatalogRestored={async () => {
            await Promise.all([
              refreshAdminStoreState().catch(() => {}),
              refreshAdminOrders().catch(() => {}),
            ]);
          }}
        />
      )}

      {/* Tab: Homepage Sections Manager (إدارة أقسام الصفحة الرئيسية) */}
      {activeTab === 'homepage_sections' && <HomepageSectionsManagerTab />}

      {/* Tab: Centralized Site Settings Manager (إعدادات الموقع الشاملة) */}
      {activeTab === 'site_config' && (
        <SiteSettingsManagerTab
          onJumpToTab={(tab) => setActiveTab(tab as DashboardTab)}
        />
      )}

      {/* Tab: Footer & Store Info Settings (إعدادات تذييل الصفحة وتفاصيل المتجر) */}
      {activeTab === 'footer_info' && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#FF6B00]/10 border border-[#FF6B00]/30 flex items-center justify-center text-[#FF6B00]">
                <FileText className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-black text-[#111113] dark:text-[#F7F6F3]">
                    إعدادات تذييل الصفحة وتفاصيل المتجر
                  </h2>
                  <span className="text-[10px] font-bold bg-[#FF6B00]/15 text-[#FF6B00] px-2 py-0.5 rounded-full border border-[#FF6B00]/25">
                    Footer & Store Info Settings
                  </span>
                </div>
                <p className="text-xs text-[#7A756D] dark:text-[#8E8980] mt-0.5">
                  تحكم مباشر في النبذة التعريفية، أرقام الهاتف والواتساب، البريد والعنوان مع التحديث الفوري بجميع لغات المتجر.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto justify-end">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="px-3.5 py-2 rounded-xl bg-[#EBE7DF] dark:bg-[#23232A] hover:bg-[#D6D0C4] dark:hover:bg-[#32323C] text-[#111113] dark:text-[#F7F6F3] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>معاينة المتجر الحقيقي</span>
              </button>
            </div>
          </div>

          {/* Success / Error Banner */}
          {footerSaveError && (
            <div className="p-4 bg-red-500/10 border-2 border-red-500/30 rounded-2xl text-xs text-red-600 dark:text-red-400 font-bold flex items-center gap-2.5 shadow-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{footerSaveError}</span>
            </div>
          )}

          {footerSavedSuccess && (
            <div className="p-4 bg-emerald-500/15 border-2 border-emerald-500/30 rounded-2xl text-xs text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2.5 shadow-sm animate-scaleUp">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <p className="font-black">تم حفظ وتحديث إعدادات تذييل الصفحة على الخادم بنجاح! ✓</p>
                <p className="text-[11px] font-normal opacity-90 mt-0.5">
                  تمت المزامنة مركزياً على الخادم لتظهر التغييرات الجديدة فورياً على جميع الأجهزة والمتصفحات.
                </p>
              </div>
            </div>
          )}

          {/* Live Footer Preview Card */}
          <div className="bg-[#0B0B0D] rounded-3xl p-5 sm:p-6 border border-[#FF6B00]/30 text-[#F7F6F3] space-y-4 shadow-xl">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#FF6B00]" />
                <h3 className="text-xs font-bold tracking-wide">
                  معاينة حية لتذييل الصفحة (Live Footer Preview)
                </h3>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-mono">
                  Real-time
                </span>
              </div>

              {/* Language Switcher for Preview */}
              <div className="flex items-center gap-1 bg-white/5 p-1 rounded-xl border border-white/10" dir="ltr">
                <button
                  type="button"
                  onClick={() => setPreviewFooterLang('ar')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    previewFooterLang === 'ar' ? 'bg-[#FF6B00] text-white shadow-xs' : 'text-[#8E8980] hover:text-white'
                  }`}
                >
                  العربية
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFooterLang('fr')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    previewFooterLang === 'fr' ? 'bg-[#FF6B00] text-white shadow-xs' : 'text-[#8E8980] hover:text-white'
                  }`}
                >
                  Français
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFooterLang('en')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    previewFooterLang === 'en' ? 'bg-[#FF6B00] text-white shadow-xs' : 'text-[#8E8980] hover:text-white'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            {/* Rendered Live Mockup */}
            <div className="bg-[#141418] rounded-2xl p-4 sm:p-5 border border-[#23232A] space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                
                {/* Brand & Dynamic Bio */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <img 
                      src="/assets/images/niapolor-emblem.webp" 
                      alt="Logo" 
                      className="w-6 h-6 rounded-full border border-[#FF6B00]/40 object-contain"
                    />
                    <span className="font-black text-sm text-white tracking-[0.06em]" dir="ltr">
                      NIAPOL<span className="text-[#FF6B00]">O</span>R
                    </span>
                  </div>
                  <p className="text-[11px] text-[#B5B0A8] leading-relaxed italic bg-black/20 p-2 rounded-xl border border-white/5">
                    "{previewFooterLang === 'ar' 
                      ? (footerDescAr || 'NIAPOLOR وجهتك الرقمية الشاملة لتسوق أحدث التقنيات، المعدات المتطورة، والمستلزمات العصرية...') 
                      : previewFooterLang === 'fr' 
                      ? (footerDescFr || footerDescAr || 'NIAPOLOR est votre destination e-commerce tout-en-un réunissant technologies de pointe...') 
                      : (footerDescEn || footerDescAr || 'NIAPOLOR is your all-in-one e-commerce destination bringing together cutting-edge technology...')}"
                  </p>
                </div>

                {/* Quick Links Preview */}
                <div className="space-y-1.5 opacity-80 hidden sm:block">
                  <span className="font-bold text-[11px] text-[#FF6B00] block">
                    {previewFooterLang === 'ar' ? 'روابط سريعة' : previewFooterLang === 'fr' ? 'Liens rapides' : 'Quick Links'}
                  </span>
                  <p className="text-[11px] text-[#8E8980]">• {previewFooterLang === 'ar' ? 'المتجر' : previewFooterLang === 'fr' ? 'Boutique' : 'Store'}</p>
                  <p className="text-[11px] text-[#8E8980]">• {previewFooterLang === 'ar' ? 'الشركات الشريكة' : previewFooterLang === 'fr' ? 'Partenaires' : 'Partners'}</p>
                  <p className="text-[11px] text-[#8E8980]">• {previewFooterLang === 'ar' ? 'ميثاق الجودة' : previewFooterLang === 'fr' ? 'Engagement' : 'Promise'}</p>
                </div>

                {/* Direct Contact Live Preview */}
                <div className="space-y-1.5">
                  <span className="font-bold text-[11px] text-[#FF6B00] block">
                    {previewFooterLang === 'ar' ? 'التواصل المباشر' : previewFooterLang === 'fr' ? 'Contact Direct' : 'Direct Contact'}
                  </span>
                  <div className="space-y-1 text-[11px] text-[#B5B0A8] font-mono">
                    <p className="flex items-center gap-1.5">
                      <Phone className="w-3 h-3 text-[#FF6B00] shrink-0" />
                      <span dir="ltr">{footerSupportPhone || '+216 21 511 162'}</span>
                    </p>
                    <p className="flex items-center gap-1.5 text-[#25D366]">
                      <MessageCircle className="w-3 h-3 shrink-0" />
                      <span dir="ltr">+{footerWhatsappPhone.replace(/\D/g, '') || '21621511162'}</span>
                    </p>
                    <p className="flex items-center gap-1.5 truncate">
                      <Mail className="w-3 h-3 text-[#FF6B00] shrink-0" />
                      <span dir="ltr" className="truncate">{footerEmail || 'contact@niapolor.tn'}</span>
                    </p>
                  </div>
                </div>

                {/* Address Live Preview */}
                <div className="space-y-1.5">
                  <span className="font-bold text-[11px] text-[#FF6B00] block">
                    {previewFooterLang === 'ar' ? 'الموقع والعنوان' : previewFooterLang === 'fr' ? 'Localisation' : 'Location'}
                  </span>
                  <p className="flex items-start gap-1.5 text-[11px] text-[#B5B0A8]">
                    <MapPin className="w-3.5 h-3.5 text-[#FF6B00] shrink-0 mt-0.5" />
                    <span>
                      {previewFooterLang === 'ar' 
                        ? (footerAddressAr || 'المركب التكنولوجي بالغزالة، أريانة') 
                        : previewFooterLang === 'fr' 
                        ? (footerAddressFr || footerAddressAr || 'Pôle Technologique El Ghazala') 
                        : (footerAddressEn || footerAddressAr || 'El Ghazala Technopark')}
                      {' • '}
                      <strong className="text-white">
                        {getGovernorateName(footerGov, previewFooterLang)}
                      </strong>
                    </span>
                  </p>
                  <p className="text-[10px] text-[#8E8980]">
                    {previewFooterLang === 'ar' 
                      ? (footerWorkingHoursAr || 'من الإثنين إلى السبت: 08:30 إلى 18:30') 
                      : previewFooterLang === 'fr' 
                      ? (footerWorkingHoursFr || footerWorkingHoursAr) 
                      : (footerWorkingHoursEn || footerWorkingHoursAr)}
                  </p>
                </div>

              </div>

              <div className="pt-3 border-t border-[#23232A] text-center text-[10px] text-[#8E8980]">
                © 2026 NIAPOLOR — {previewFooterLang === 'ar' ? 'كافة الحقوق محفوظة. الجمهورية التونسية.' : previewFooterLang === 'fr' ? 'Tous droits réservés. République Tunisienne.' : 'All rights reserved. Republic of Tunisia.'}
              </div>
            </div>
          </div>

          {/* The Main Edit Form */}
          <form onSubmit={handleSaveFooterSettings} className="space-y-6">
            
            {/* Card 1: Store Description (Multilingual) */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#FF6B00]" />
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                    1. وصف المتجر والنبذة التعريفية (Store Bio & Descriptions)
                  </h3>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EBE7DF] dark:bg-[#23232A] text-[#5A5854] dark:text-[#B5B0A8]">
                  تظهر في تذييل الصفحة بجميع اللغات
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Arabic Bio */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block flex items-center justify-between text-[#111113] dark:text-[#F7F6F3]">
                    <span>النبذة التعريفية (بالعربية):</span>
                    <span className="text-[10px] font-mono text-[#FF6B00] font-bold">AR</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={footerDescAr}
                    onChange={e => setFooterDescAr(e.target.value)}
                    placeholder="NIAPOLOR وجهتك الرقمية الشاملة لتسوق أحدث التقنيات، المعدات المتطورة، والمستلزمات العصرية..."
                    className="w-full text-xs p-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none resize-none leading-relaxed"
                  />
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block text-end">
                    {footerDescAr.length} حرفاً
                  </span>
                </div>

                {/* French Bio */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block flex items-center justify-between text-[#111113] dark:text-[#F7F6F3]">
                    <span>النبذة التعريفية (بالفرنسية):</span>
                    <span className="text-[10px] font-mono text-[#FF6B00] font-bold">FR</span>
                  </label>
                  <textarea
                    rows={3}
                    value={footerDescFr}
                    onChange={e => setFooterDescFr(e.target.value)}
                    placeholder="NIAPOLOR est votre destination e-commerce tout-en-un réunissant technologies de pointe, équipements..."
                    className="w-full text-xs p-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none resize-none leading-relaxed"
                    dir="ltr"
                  />
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block text-end font-mono">
                    {footerDescFr.length} chars
                  </span>
                </div>

                {/* English Bio */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block flex items-center justify-between text-[#111113] dark:text-[#F7F6F3]">
                    <span>النبذة التعريفية (بالإنجليزية):</span>
                    <span className="text-[10px] font-mono text-[#FF6B00] font-bold">EN</span>
                  </label>
                  <textarea
                    rows={3}
                    value={footerDescEn}
                    onChange={e => setFooterDescEn(e.target.value)}
                    placeholder="NIAPOLOR is your all-in-one e-commerce destination bringing together cutting-edge technology..."
                    className="w-full text-xs p-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none resize-none leading-relaxed"
                    dir="ltr"
                  />
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block text-end font-mono">
                    {footerDescEn.length} chars
                  </span>
                </div>
              </div>
            </div>

            {/* Card 2: Contact Numbers & Email */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#FF6B00]" />
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                    2. أرقام الاتصال وقنوات التواصل الرسمية (Official Contact & Support Channels)
                  </h3>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  روابط تفاعلية بالنقر
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                
                {/* Support Phone */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    رقم الهاتف الرسمي للدعم والمبيعات:
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#7A756D] dark:text-[#8E8980] absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={footerSupportPhone}
                      onChange={e => setFooterSupportPhone(e.target.value)}
                      placeholder="+216 21 511 162"
                      className="w-full text-xs py-2.5 pl-9 pr-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] font-mono focus:border-[#FF6B00] outline-none"
                      dir="ltr"
                    />
                  </div>
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">
                    يُفعّل زر الاتصال المباشر tel:{footerSupportPhone}
                  </span>
                </div>

                {/* WhatsApp Phone */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    رقم الواتساب الرسمي (أرقام فقط):
                  </label>
                  <div className="relative">
                    <MessageCircle className="w-4 h-4 text-[#25D366] absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={footerWhatsappPhone}
                      onChange={e => setFooterWhatsappPhone(e.target.value)}
                      placeholder="21621511162"
                      className="w-full text-xs py-2.5 pl-9 pr-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] font-mono focus:border-[#FF6B00] outline-none"
                      dir="ltr"
                    />
                  </div>
                  <span className="text-[10px] text-[#25D366] font-bold block">
                    رابط المحادثة المباشر: wa.me/{footerWhatsappPhone.replace(/\D/g, '')}
                  </span>
                </div>

                {/* Support Email */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    بريد الدعم الفني والمراسلات:
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#7A756D] dark:text-[#8E8980] absolute left-3 top-3" />
                    <input
                      type="email"
                      required
                      value={footerEmail}
                      onChange={e => setFooterEmail(e.target.value)}
                      placeholder="contact@niapolor.tn"
                      className="w-full text-xs py-2.5 pl-9 pr-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] font-mono focus:border-[#FF6B00] outline-none"
                      dir="ltr"
                    />
                  </div>
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">
                    يُفعّل إرسال البريد المباشر mailto:{footerEmail}
                  </span>
                </div>

              </div>
            </div>

            {/* Card 3: Physical Address & Location */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#FF6B00]" />
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                    3. العنوان المكتوب والموقع الجغرافي (Store Physical Address & Location)
                  </h3>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  متوافق مع محركات البحث SEO
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                
                {/* Arabic Address */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    العنوان المكتوب (بالعربية):
                  </label>
                  <input
                    type="text"
                    required
                    value={footerAddressAr}
                    onChange={e => setFooterAddressAr(e.target.value)}
                    placeholder="المركب التكنولوجي بالغزالة، أريانة / تونس"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                  />
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">يظهر في واجهة المتجر العربية</span>
                </div>

                {/* French Address */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    العنوان بالفرنسية (FR):
                  </label>
                  <input
                    type="text"
                    value={footerAddressFr}
                    onChange={e => setFooterAddressFr(e.target.value)}
                    placeholder="Pôle Technologique El Ghazala, Ariana"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                    dir="ltr"
                  />
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">يظهر في النسخة الفرنسية</span>
                </div>

                {/* English Address */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    العنوان بالإنجليزية (EN):
                  </label>
                  <input
                    type="text"
                    value={footerAddressEn}
                    onChange={e => setFooterAddressEn(e.target.value)}
                    placeholder="El Ghazala Technopark, Ariana / Tunis"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                    dir="ltr"
                  />
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">يظهر في النسخة الإنجليزية</span>
                </div>

                {/* Governorate Select */}
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">
                    ولاية المقر التونسي الرئيسي:
                  </label>
                  <select
                    value={footerGov}
                    onChange={e => setFooterGov(e.target.value)}
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                  >
                    {TUNISIAN_GOVERNORATES.map(gov => (
                      <option key={gov.id} value={gov.id} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">
                        {gov.nameAr} ({gov.nameFr})
                      </option>
                    ))}
                  </select>
                  <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">إحدى ولايات تونس الـ 24</span>
                </div>

              </div>
            </div>

            {/* Card 4: Working Hours */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#FF6B00]" />
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                    4. أوقات العمل والدعم الفني (Support Working Hours)
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">أوقات العمل (بالعربية):</label>
                  <input
                    type="text"
                    value={footerWorkingHoursAr}
                    onChange={e => setFooterWorkingHoursAr(e.target.value)}
                    placeholder="من الإثنين إلى السبت: 08:30 إلى 18:30"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                  />
                </div>

                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">أوقات العمل (بالفرنسية):</label>
                  <input
                    type="text"
                    value={footerWorkingHoursFr}
                    onChange={e => setFooterWorkingHoursFr(e.target.value)}
                    placeholder="Du Lundi au Samedi : 08h30 à 18h30"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                    dir="ltr"
                  />
                </div>

                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">أوقات العمل (بالإنجليزية):</label>
                  <input
                    type="text"
                    value={footerWorkingHoursEn}
                    onChange={e => setFooterWorkingHoursEn(e.target.value)}
                    placeholder="Monday to Saturday: 08:30 to 18:30"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            {/* Card 5: Legal Entity, Returns & Delivery Settings */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#FF6B00]" />
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                    5. المعطيات القانونية وسياسة الإرجاع والتوصيل (اختياري)
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">الاسم القانوني للشركة / الكيان:</label>
                  <input
                    type="text"
                    value={footerLegalEntity}
                    onChange={e => setFooterLegalEntity(e.target.value)}
                    placeholder="اتركه فارغاً إذا لم يُستكمل التسجيل بعد"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                  />
                </div>

                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">المعرّف الجبائي / السجل الوطني (RNE):</label>
                  <input
                    type="text"
                    value={footerCommercialId}
                    onChange={e => setFooterCommercialId(e.target.value)}
                    placeholder="مثال: RNE / MF (يُعرض فقط عند إدخاله)"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none font-mono"
                    dir="ltr"
                  />
                </div>

                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">مدة الإرجاع والاستبدال (بالأيام):</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={footerReturnDays}
                    onChange={e => setFooterReturnDays(e.target.value)}
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none font-mono"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">مهلة التوصيل (بالعربية):</label>
                  <input
                    type="text"
                    value={footerDeliveryAr}
                    onChange={e => setFooterDeliveryAr(e.target.value)}
                    placeholder="24-48 ساعة لتونس الكبرى و48-72 ساعة لباقي الولايات"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                  />
                </div>

                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">مهلة التوصيل (بالفرنسية):</label>
                  <input
                    type="text"
                    value={footerDeliveryFr}
                    onChange={e => setFooterDeliveryFr(e.target.value)}
                    placeholder="24-48h Grand Tunis, 48-72h autres gouvernorats"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                    dir="ltr"
                  />
                </div>

                <div className="bg-white dark:bg-[#141418] p-4 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <label className="text-xs font-bold block text-[#111113] dark:text-[#F7F6F3]">مهلة التوصيل (بالإنجليزية):</label>
                  <input
                    type="text"
                    value={footerDeliveryEn}
                    onChange={e => setFooterDeliveryEn(e.target.value)}
                    placeholder="24-48h Greater Tunis, 48-72h other governorates"
                    className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-[#111113] dark:text-[#F7F6F3] focus:border-[#FF6B00] outline-none"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            {/* Bottom Actions Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 bg-[#F3F1EC] dark:bg-[#18181D] rounded-2xl border border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={footerSaving}
                  className="px-6 py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 active:scale-95"
                >
                  <Save className="w-4 h-4" />
                  <span>{footerSaving ? 'جارٍ الحفظ والمزامنة...' : 'حفظ التغييرات وتطبيق فوري على التذييل ✓'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFooterDescAr(INITIAL_SITE_SETTINGS.description.ar);
                    setFooterDescFr(INITIAL_SITE_SETTINGS.description.fr);
                    setFooterDescEn(INITIAL_SITE_SETTINGS.description.en);
                    setFooterSupportPhone(INITIAL_SITE_SETTINGS.supportPhone);
                    setFooterWhatsappPhone(INITIAL_SITE_SETTINGS.whatsappPhone);
                    setFooterEmail(INITIAL_SITE_SETTINGS.officialEmail);
                    setFooterAddressAr(INITIAL_SITE_SETTINGS.address);
                    setFooterAddressFr(INITIAL_SITE_SETTINGS.addressMultilingual?.fr || '');
                    setFooterAddressEn(INITIAL_SITE_SETTINGS.addressMultilingual?.en || '');
                    setFooterGov(INITIAL_SITE_SETTINGS.governorate);
                    setFooterWorkingHoursAr(INITIAL_SITE_SETTINGS.workingHours.ar);
                    setFooterWorkingHoursFr(INITIAL_SITE_SETTINGS.workingHours.fr);
                    setFooterWorkingHoursEn(INITIAL_SITE_SETTINGS.workingHours.en);
                    setFooterLegalEntity(INITIAL_SITE_SETTINGS.legalEntityName || '');
                    setFooterCommercialId(INITIAL_SITE_SETTINGS.commercialRegisterId || '');
                    setFooterReturnDays(String(INITIAL_SITE_SETTINGS.returnWindowDays ?? 7));
                    setFooterDeliveryAr(INITIAL_SITE_SETTINGS.deliveryTimeEstimate?.ar || '');
                    setFooterDeliveryFr(INITIAL_SITE_SETTINGS.deliveryTimeEstimate?.fr || '');
                    setFooterDeliveryEn(INITIAL_SITE_SETTINGS.deliveryTimeEstimate?.en || '');
                  }}
                  className="px-4 py-3 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#32323C] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-[#F7F6F3] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة القيم الافتراضية</span>
                </button>
              </div>

              {footerSavedSuccess && (
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تم التحديث الفوري في تذييل المتجر لجميع اللغات!</span>
                </span>
              )}
            </div>

          </form>
        </div>
      )}

      {/* Tab: Legal Compliance, Tunisian Corporate Disclosures & Consent Audit */}
      {activeTab === 'legal_compliance' && (() => {
        const disclosures = resolveLegalDisclosures(siteSettings, 'ar');
        const missingLabels: Record<string, string> = {
          entityName: 'الاسم القانوني للشركة',
          legalForm: 'الشكل القانوني (SARL / SUARL...)',
          rneNumber: 'معرّف السجل الوطني (RNE)',
          taxId: 'المعرّف الجبائي (Matricule Fiscal)',
          publicationDirector: 'الممثل القانوني / مدير النشر',
          hostingProvider: 'مزوّد الاستضافة السحابية',
        };
        const sourceLabels: Record<string, string> = {
          all: 'الكل',
          checkout_order: 'طلبات الشراء',
          customer_registration: 'تسجيل الحسابات',
          seller_onboarding: 'اتفاقيات الشركاء',
          cookie_preferences: 'تفضيلات التخزين',
          privacy_request: 'طلبات الخصوصية',
        };
        return (
          <div className="space-y-6">
            {/* Disclosure Completion Overview */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#FF6B00]/10 border border-[#FF6B00]/30 flex items-center justify-center text-[#FF6B00]">
                    <Scale className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-[#111113] dark:text-[#F7F6F3]">
                      مركز الامتثال القانوني والخصوصية (التشريع التونسي)
                    </h2>
                    <p className="text-xs text-[#7A756D] dark:text-[#8E8980]">
                      القانون 2000-83 (التجارة الإلكترونية) · القانون الأساسي 2004-63 (INPDP) · القانون 2018-52 (RNE)
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setLegalPreviewTopic('legal')}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] text-xs font-bold hover:border-[#FF6B00] cursor-pointer"
                  >
                    معاينة صفحة البيانات القانونية
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegalPreviewTopic('seller_terms')}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] text-xs font-bold hover:border-[#FF6B00] cursor-pointer"
                  >
                    شروط البائعين والشركاء
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-[#141418] rounded-2xl p-4 border border-[#E6E2D8] dark:border-[#23232A] space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>اكتمال المعرّفات القانونية الإلزامية قبل النشر التجاري الواسع</span>
                  <span className="font-mono text-[#FF6B00]">{disclosures.completionPercent}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#EBE7DF] dark:bg-[#23232A] overflow-hidden">
                  <div
                    className={`h-full bg-[#FF6B00] transition-all ${
                      disclosures.completionPercent >= 100
                        ? 'w-full'
                        : disclosures.completionPercent >= 80
                        ? 'w-5/6'
                        : disclosures.completionPercent >= 65
                        ? 'w-2/3'
                        : disclosures.completionPercent >= 45
                        ? 'w-1/2'
                        : disclosures.completionPercent >= 30
                        ? 'w-1/3'
                        : disclosures.completionPercent >= 10
                        ? 'w-1/6'
                        : 'w-0'
                    }`}
                  />
                </div>
                {disclosures.missingMandatoryKeys.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {disclosures.missingMandatoryKeys.map((k) => (
                      <span
                        key={k}
                        className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25"
                      >
                        ناقص: {missingLabels[k] || k}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>جميع المعرّفات الأساسية مضبوطة ومعلنة بشفافية في الصفحة القانونية.</span>
                  </p>
                )}
              </div>
            </div>

            {/* Legal Profile Configuration Form */}
            <form
              onSubmit={handleSaveLegalProfile}
              className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                  1. معرّفات الكيان القانوني والسجل الوطني والاستضافة (لا تُملأ إلا ببيانات حقيقية)
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">الاسم القانوني / التسمية الاجتماعية</label>
                  <input
                    type="text"
                    value={legalEntityInput}
                    onChange={(e) => setLegalEntityInput(e.target.value)}
                    placeholder="مثال: Société NIAPOLOR..."
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">الشكل القانوني</label>
                  <input
                    type="text"
                    value={legalFormInput}
                    onChange={(e) => setLegalFormInput(e.target.value)}
                    placeholder="SUARL / SARL / المؤسسة الفردية"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">معرّف السجل الوطني للمؤسسات (RNE)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={legalRneInput}
                    onChange={(e) => setLegalRneInput(e.target.value)}
                    placeholder="1234567A"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">المعرّف الجبائي (Matricule Fiscal)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={legalTaxIdInput}
                    onChange={(e) => setLegalTaxIdInput(e.target.value)}
                    placeholder="1234567/A/M/000"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">رأس المال الاجتماعي (اختياري)</label>
                  <input
                    type="text"
                    value={legalCapitalInput}
                    onChange={(e) => setLegalCapitalInput(e.target.value)}
                    placeholder="مثال: 10 000 DT"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">الممثل القانوني / مدير النشر</label>
                  <input
                    type="text"
                    value={legalDirectorInput}
                    onChange={(e) => setLegalDirectorInput(e.target.value)}
                    placeholder="الاسم والصفة القانونية"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">بريد حماية المعطيات (INPDP)</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={legalDpoEmailInput}
                    onChange={(e) => setLegalDpoEmailInput(e.target.value)}
                    placeholder="privacy@niapolor.tn"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">مزوّد الاستضافة والبنية السحابية</label>
                  <input
                    type="text"
                    value={legalHostingProviderInput}
                    onChange={(e) => setLegalHostingProviderInput(e.target.value)}
                    placeholder="مثال: Render / Google Cloud EMEA..."
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">عنوان مقر الاستضافة</label>
                  <input
                    type="text"
                    value={legalHostingAddressInput}
                    onChange={(e) => setLegalHostingAddressInput(e.target.value)}
                    placeholder="عنوان الشركة المستضيفة"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">رقم إصدار السياسات</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={legalPolicyVersionInput}
                    onChange={(e) => setLegalPolicyVersionInput(e.target.value)}
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">تاريخ السريان</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={legalEffectiveDateInput}
                    onChange={(e) => setLegalEffectiveDateInput(e.target.value)}
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">مهلة العدول (أيام — القانون 2000-83)</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    dir="ltr"
                    value={legalRetractionDaysInput}
                    onChange={(e) => setLegalRetractionDaysInput(e.target.value)}
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">قناة معالجة الشكاوى والوساطة</label>
                  <input
                    type="text"
                    value={legalMediationInput}
                    onChange={(e) => setLegalMediationInput(e.target.value)}
                    placeholder="بريد أو هاتف خدمة النزاعات"
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">هاتف حماية المعطيات (اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={legalDpoPhoneInput}
                    onChange={(e) => setLegalDpoPhoneInput(e.target.value)}
                    placeholder="+216 ..."
                    className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">ملاحظة قانونية إضافية (AR)</label>
                  <textarea
                    rows={2}
                    value={legalCustomAr}
                    onChange={(e) => setLegalCustomAr(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent resize-none outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">Note légale additionnelle (FR)</label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={legalCustomFr}
                    onChange={(e) => setLegalCustomFr(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent resize-none outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="bg-white dark:bg-[#141418] p-3.5 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                  <label className="text-xs font-bold block">Additional Legal Notice (EN)</label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={legalCustomEn}
                    onChange={(e) => setLegalCustomEn(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent resize-none outline-none focus:border-[#FF6B00]"
                  />
                </div>
              </div>

              {legalProfileError && (
                <p className="text-xs font-bold text-red-600 dark:text-red-400">{legalProfileError}</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  disabled={legalProfileSaving}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#e05e00] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{legalProfileSaving ? 'جارٍ الحفظ...' : 'حفظ ونشر المعطيات القانونية'}</span>
                </button>
                {legalProfileSaved && (
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>تم حفظ البيانات القانونية في الخادم وتحديث الصفحة القانونية فوراً!</span>
                  </span>
                )}
              </div>
            </form>

            {/* Real Legal Consent & Privacy Requests Audit Log */}
            <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                <div>
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                    2. سجل إثبات الموافقات القانونية وطلبات حماية المعطيات (INPDP / الفصل 36)
                  </h3>
                  <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                    يسجل فقط الأحداث الفعلية الناتجة عن موافقات العملاء، الطلبات، البائعين، التفضيلات، أو طلبات الحقوق الشخصية.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadLegalAudit(legalConsentFilter)}
                  disabled={legalAuditLoading}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#FF6B00] ${legalAuditLoading ? 'animate-spin' : ''}`} />
                  <span>تحديث السجل</span>
                </button>
              </div>

              {/* Summary Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
                {[
                  { label: 'إجمالي السجلات', value: legalAuditSummary.totalConsents },
                  { label: 'موافقات الطلبات', value: legalAuditSummary.checkoutConsents },
                  { label: 'موافقات التسجيل', value: legalAuditSummary.registrationConsents },
                  { label: 'اتفاقيات الشركاء', value: legalAuditSummary.sellerConsents },
                  { label: 'خيارات التخزين', value: legalAuditSummary.cookieChoices },
                  {
                    label: `طلبات الخصوصية (${legalAuditSummary.pendingPrivacyRequests} مفتوح)`,
                    value: legalAuditSummary.privacyRequests,
                  },
                ].map((stat, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A]"
                  >
                    <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">{stat.label}</span>
                    <strong className="text-base font-black text-[#FF6B00] font-mono">{stat.value}</strong>
                  </div>
                ))}
              </div>

              {/* Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {Object.entries(sourceLabels).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLegalConsentFilter(key)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
                      legalConsentFilter === key
                        ? 'bg-[#111113] dark:bg-[#FF6B00] text-white'
                        : 'bg-white dark:bg-[#141418] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {legalAuditError && (
                <p className="text-xs font-bold text-red-600 dark:text-red-400">{legalAuditError}</p>
              )}

              {legalAuditEntries.length === 0 ? (
                <div className="p-6 text-center rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] text-xs text-[#7A756D] dark:text-[#8E8980]">
                  لا توجد سجلات مطابقة لهذا التصنيف حتى الآن.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                  {legalAuditEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3.5 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FF6B00]/10 text-[#FF6B00]">
                            {sourceLabels[entry.source] || entry.source}
                          </span>
                          {entry.actorLabel && <strong className="truncate">{entry.actorLabel}</strong>}
                          {entry.trackingNumber && (
                            <span className="font-mono text-[11px] text-[#7A756D]">{entry.trackingNumber}</span>
                          )}
                          {entry.cookieConsentChoice && (
                            <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-[#F3F1EC] dark:bg-[#18181D]">
                              {entry.cookieConsentChoice}
                            </span>
                          )}
                          {entry.requestType && (
                            <span className="font-bold text-[10px] px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
                              {entry.requestType} · {entry.requestStatus || 'recorded'}
                            </span>
                          )}
                        </div>
                        {entry.requestDetails && (
                          <p className="text-[11px] text-[#5A5854] dark:text-[#B5B0A8]">{entry.requestDetails}</p>
                        )}
                        <p className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-mono">
                          v{entry.termsVersion} · {entry.language.toUpperCase()} · {new Date(entry.acceptedAt).toLocaleString('ar-TN')}
                          {entry.ipMasked ? ` · ${entry.ipMasked}` : ''}
                        </p>
                      </div>

                      {entry.source === 'privacy_request' && entry.requestStatus !== 'completed' && (
                        <div className="flex items-center gap-2 shrink-0">
                          {entry.requestStatus !== 'reviewed' && (
                            <button
                              type="button"
                              disabled={legalRequestBusyId === entry.id}
                              onClick={async () => {
                                setLegalRequestBusyId(entry.id);
                                const res = await updateAdminPrivacyRequestStatus(entry.id, 'reviewed');
                                setLegalRequestBusyId(null);
                                if (res.ok) void loadLegalAudit(legalConsentFilter);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              قيد المراجعة
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={legalRequestBusyId === entry.id}
                            onClick={async () => {
                              setLegalRequestBusyId(entry.id);
                              const res = await updateAdminPrivacyRequestStatus(entry.id, 'completed');
                              setLegalRequestBusyId(null);
                              if (res.ok) void loadLegalAudit(legalConsentFilter);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            مكتمل التنفيذ
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Tab 3: Products Management */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7A756D] dark:text-[#8E8980] absolute right-3 top-3" />
              <input
                type="text"
                placeholder="ابحث بالاسم، الشركة، اسم البائع، الهاتف، أو الولاية..."
                value={prodSearch}
                onChange={e => setProdSearch(e.target.value)}
                className="w-full text-xs py-2.5 pr-9 pl-3 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] bg-[#F3F1EC] dark:bg-[#18181D] text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                resetProductForm('company');
                setShowAddProdModal(true);
              }}
              className="px-4 py-2.5 rounded-2xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer active:scale-95 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>+ إضافة منتج جديد</span>
            </button>
          </div>

          {/* Products List Mobile Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredProducts.map(p => {
              const prodName = p.name[language] || p.name.ar;
              const sellerTypeLabel =
                p.sellerType === 'citizen'
                  ? 'مواطن بائع'
                  : p.sellerType === 'store'
                  ? 'متجر'
                  : p.sellerType === 'distributor'
                  ? 'موزع'
                  : 'شركة';
              const isOriginalSellerStock =
                p.inventoryLocation === 'original_seller' || p.sellerType === 'citizen';
              const govDisplay = getGovernorateName(p.governorate, 'ar');
              return (
                <div 
                  key={p.id}
                  className="p-3 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] flex items-center justify-between gap-3 shadow-2xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img 
                      src={p.images[0] || '/assets/images/niapolor-badge.webp'}
                      alt={prodName}
                      referrerPolicy="no-referrer"
                      onError={handleStoreImageError}
                      onLoad={handleStoreImageLoad}
                      className="w-14 h-14 rounded-xl object-contain bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] p-1 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-xs font-bold text-[#111113] dark:text-[#F7F6F3] truncate">
                          {prodName}
                        </h4>
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-md ${
                          p.sellerType === 'citizen'
                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                            : 'bg-black/5 dark:bg-white/10 text-[#5A5854] dark:text-[#B5B0A8]'
                        }`}>
                          {sellerTypeLabel}
                        </span>
                        {p.condition === 'used' && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            مستعمل
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block truncate">
                        {p.sellerType === 'citizen' && p.privateSellerInfo?.sellerName
                          ? `${p.privateSellerInfo.sellerName} (${govDisplay}${p.delegation ? ` - ${p.delegation}` : ''})`
                          : `${p.companyName} • ${govDisplay}`}{' '}
                        •{' '}
                        {isOriginalSellerStock
                          ? `لدى البائع الأصلي (${p.sellerConfirmedQuantity ?? p.stock})`
                          : p.stock > 0
                          ? `مخزون NIAPOLOR: ${p.stock}`
                          : 'نفد المخزون'}
                      </span>
                      {p.sellerType === 'citizen' && p.privateSellerInfo && (
                        <span className="text-[10px] text-[#5A5854] dark:text-[#B5B0A8] block truncate font-mono" dir="ltr">
                          {p.privateSellerInfo.sellerPhone}{' '}
                          {!p.privateSellerInfo.approvedForListing && '• [بانتظار موافقة البائع]'}
                        </span>
                      )}
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs font-black text-[#FF6B00] font-mono">
                          {p.price.toFixed(3)} د.ت
                        </span>
                        {p.originalPrice && p.originalPrice > p.price && (
                          <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] line-through">
                            {p.originalPrice.toFixed(3)}
                          </span>
                        )}
                        {p.priceNegotiable && (
                          <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400">
                            قابل للتفاوض
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        setTabActionError('');
                        if (
                          p.sellerType === 'citizen' &&
                          !p.active &&
                          p.privateSellerInfo?.approvedForListing !== true
                        ) {
                          setTabActionError(
                            'لا يمكن نشر منتج مواطن بائع قبل تفعيل موافقة البائع من زر التعديل.'
                          );
                          return;
                        }
                        const res = await toggleProductActive(p.id);
                        if (!res.ok) setTabActionError(res.error || 'تعذر تحديث حالة المنتج على الخادم.');
                      }}
                      className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                        p.active ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30' : 'bg-[#EBE7DF] dark:bg-[#23232A] text-[#7A756D] dark:text-[#8E8980] border-[#D6D0C4] dark:border-[#32323C]'
                      }`}
                      title={p.active ? 'نشط بالمتجر' : 'معطل'}
                    >
                      {p.active ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditProduct(p)}
                      className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 border border-blue-500/20 hover:bg-blue-500/20 cursor-pointer"
                      title="تعديل المنتج"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError('');
                        setDeleteConfirmModal({
                          isOpen: true,
                          step: 1,
                          type: 'product',
                          id: p.id,
                          title: prodName,
                        });
                      }}
                      className="p-1.5 rounded-lg bg-red-500/10 text-red-600 border border-red-500/20 hover:bg-red-500/20 cursor-pointer"
                      title="حذف المنتج نهائياً"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 4: Categories & Subcategories */}
      {activeTab === 'categories' && (() => {
        const missingPreview = mergeMissingMarketplaceCategories(categories);
        const mainCategories = sortCategories(
          categories.filter((c) => c.id !== 'all' && !c.parentId)
        );
        const mainIdsSet = new Set(mainCategories.map((m) => m.id));
        const orphanSubcategories = sortCategories(
          categories.filter((c) => c.id !== 'all' && c.parentId && !mainIdsSet.has(c.parentId))
        );
        return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black">أقسام وتصنيفات المتجر (متعددة اللغات)</h3>
              <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                إدارة الأقسام الرئيسية والفرعية، الترجمة (AR / FR / EN)، الترتيب، الإظهار/الإخفاء، ورفع الصور يدوياً دون حذف أي بيانات حالية.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {missingPreview.addedCount > 0 && (
                <button
                  type="button"
                  disabled={catSyncing}
                  onClick={() => {
                    void handleSyncMarketplaceCategories();
                  }}
                  className="px-3 py-2 rounded-2xl bg-[#111113] dark:bg-[#23232C] hover:bg-[#FF6B00] text-white text-[11px] font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60 transition-colors"
                  title="إضافة الأقسام الـ 10 الرئيسية وفروعها الناقصة فقط دون تعديل أو حذف الأقسام الحالية"
                >
                  <FolderTree className="w-3.5 h-3.5" />
                  <span>
                    {catSyncing
                      ? 'جارٍ الإضافة...'
                      : `استيراد الأقسام القياسية (+${missingPreview.addedCount})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openAddCategoryModal('')}
                className="px-3.5 py-2 rounded-2xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة قسم</span>
              </button>
            </div>
          </div>

          {catActionNotice && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200 text-xs font-bold flex items-center justify-between gap-2">
              <span>{catActionNotice}</span>
              <button
                type="button"
                onClick={() => setCatActionNotice('')}
                className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {mainCategories.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-dashed border-[#D6D0C4] dark:border-[#32323C] text-center space-y-2">
              <p className="text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8]">
                لا توجد أقسام محفوظة في قاعدة البيانات بعد. اضغط على &quot;استيراد الأقسام القياسية&quot; لإضافة 10 أقسام رئيسية و53 قسماً فرعياً بـ 3 لغات (بدون صور وهمية)، أو أضف قسماً يدوياً.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {mainCategories.map((c, idx) => {
                const subcats = sortCategories(
                  categories.filter((sub) => sub.parentId === c.id)
                );
                const descendantIds = getCategoryDescendantIds(categories, c.id);
                const totalCount = products.filter((p) => descendantIds.has(p.category)).length;
                const isHidden = c.visible === false;
                const isExpanded = Boolean(expandedCatIds[c.id]);
                const frName = resolveCategoryLabel(c, 'fr');
                const enName = resolveCategoryLabel(c, 'en');

                return (
                  <div
                    key={c.id}
                    className={`rounded-2xl border transition-colors ${
                      isHidden
                        ? 'bg-[#F3F1EC]/50 dark:bg-[#141418]/60 border-[#E6E2D8] dark:border-[#23232A] opacity-75'
                        : 'bg-[#F3F1EC] dark:bg-[#18181D] border-[#E6E2D8] dark:border-[#23232A]'
                    }`}
                  >
                    <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {c.imageUrl ? (
                          <img
                            src={c.imageUrl}
                            alt={c.label}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-xl object-cover border border-[#E6E2D8] dark:border-[#23232A] bg-[#131317] shrink-0"
                          />
                        ) : (
                          <span className="text-xl w-10 h-10 rounded-xl bg-white dark:bg-[#141418] flex items-center justify-center border border-[#E6E2D8] dark:border-[#23232A] shrink-0">
                            {c.icon || '📦'}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-black truncate">{c.labels?.ar || c.label}</span>
                            {isHidden && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                مخفي
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block truncate" dir="ltr">
                            {enName} · {frName}
                          </span>
                          <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">
                            {totalCount} منتج · {subcats.length} قسم فرعي
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openAddCategoryModal(c.id)}
                          className="px-2 py-1 rounded-lg text-[10px] font-bold text-[#FF6B00] bg-[#FF6B00]/10 hover:bg-[#FF6B00]/20 cursor-pointer transition-colors"
                          title="إضافة قسم فرعي"
                        >
                          + فرعي
                        </button>
                        {subcats.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCatIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                            }
                            className="px-2 py-1 rounded-lg text-[10px] font-bold text-[#5A5854] dark:text-[#B5B0A8] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            {isExpanded ? 'طيّ' : `الفروع (${subcats.length})`}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void handleMoveCategoryOrder(c, -1)}
                          className="p-1.5 rounded-lg text-[#7A756D] hover:text-[#111113] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                          title="تحريك للأعلى"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === mainCategories.length - 1}
                          onClick={() => void handleMoveCategoryOrder(c, 1)}
                          className="p-1.5 rounded-lg text-[#7A756D] hover:text-[#111113] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                          title="تحريك للأسفل"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleCategoryVisible(c)}
                          className="p-1.5 rounded-lg text-[#7A756D] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 cursor-pointer"
                          title={isHidden ? 'إظهار في المتجر' : 'إخفاء من المتجر'}
                        >
                          {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCategoryModal(c)}
                          className="p-1.5 rounded-lg text-[#7A756D] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 cursor-pointer transition-colors"
                          title="تعديل القسم"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteConfirmModal({
                              isOpen: true,
                              step: 1,
                              type: 'category',
                              id: c.id,
                              title: c.labels?.ar || c.label,
                            });
                          }}
                          className="p-1.5 rounded-lg text-[#7A756D] hover:text-red-600 hover:bg-red-500/10 cursor-pointer transition-colors"
                          title="حذف هذا القسم نهائياً"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && subcats.length > 0 && (
                      <div className="px-3 pb-3 pt-1 border-t border-[#E6E2D8] dark:border-[#23232A] grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {subcats.map((sub, sIdx) => {
                          const subCount = products.filter((p) => p.category === sub.id).length;
                          const subHidden = sub.visible === false;
                          return (
                            <div
                              key={sub.id}
                              className={`px-2.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] flex items-center justify-between gap-2 ${
                                subHidden ? 'opacity-65' : ''
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {sub.imageUrl ? (
                                  <img
                                    src={sub.imageUrl}
                                    alt={sub.label}
                                    referrerPolicy="no-referrer"
                                    className="w-7 h-7 rounded-lg object-cover shrink-0"
                                  />
                                ) : (
                                  <span className="text-sm w-7 h-7 rounded-lg bg-[#F3F1EC] dark:bg-[#1C1C23] flex items-center justify-center shrink-0">
                                    {sub.icon || '↳'}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <span className="text-[11px] font-bold block truncate">
                                    {sub.labels?.ar || sub.label}
                                    {subHidden ? ' (مخفي)' : ''}
                                  </span>
                                  <span className="text-[9px] text-[#7A756D] dark:text-[#8E8980] block truncate" dir="ltr">
                                    {resolveCategoryLabel(sub, 'en')} · {resolveCategoryLabel(sub, 'fr')} ({subCount})
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={sIdx === 0}
                                  onClick={() => void handleMoveCategoryOrder(sub, -1)}
                                  className="p-1 rounded text-[#7A756D] hover:text-[#111113] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                                  title="تحريك للأعلى"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={sIdx === subcats.length - 1}
                                  onClick={() => void handleMoveCategoryOrder(sub, 1)}
                                  className="p-1 rounded text-[#7A756D] hover:text-[#111113] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                                  title="تحريك للأسفل"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleCategoryVisible(sub)}
                                  className="p-1 rounded text-[#7A756D] hover:text-[#FF6B00] cursor-pointer"
                                  title={subHidden ? 'إظهار' : 'إخفاء'}
                                >
                                  {subHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditCategoryModal(sub)}
                                  className="p-1 rounded text-[#7A756D] hover:text-[#FF6B00] cursor-pointer"
                                  title="تعديل القسم الفرعي"
                                >
                                  <Edit className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteError('');
                                    setDeleteConfirmModal({
                                      isOpen: true,
                                      step: 1,
                                      type: 'category',
                                      id: sub.id,
                                      title: sub.labels?.ar || sub.label,
                                    });
                                  }}
                                  className="p-1 rounded text-[#7A756D] hover:text-red-600 cursor-pointer"
                                  title="حذف"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {orphanSubcategories.length > 0 && (
                <div className="p-3 rounded-2xl border border-amber-300/60 dark:border-amber-700/50 bg-amber-50/40 dark:bg-amber-950/15 space-y-2">
                  <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 block">
                    أقسام فرعية بدون قسم رئيسي مرتبط ({orphanSubcategories.length})
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {orphanSubcategories.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => openEditCategoryModal(sub)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] text-[11px] font-bold cursor-pointer hover:border-[#FF6B00]"
                      >
                        {sub.icon || '📦'} {sub.labels?.ar || sub.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        );
      })()}

      {/* Tab 5: Partners & Brands */}
      {activeTab === 'partners' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black">الشركاء والموزعون والعلامات</h3>
              <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">إدارة العلامات التجارية الشريكة لمتجر NIAPOLOR</p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddPartnerModal(true)}
              className="px-3.5 py-2 rounded-2xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>+ إضافة شريك</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {companies.map(comp => (
              <div
                key={comp.id}
                className="p-3.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] flex items-center justify-between gap-3 shadow-2xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={comp.logo || '/assets/images/niapolor-badge.webp'}
                    alt={comp.name}
                    referrerPolicy="no-referrer"
                    onError={handleStoreImageError}
                    onLoad={handleStoreImageLoad}
                    className="w-12 h-12 rounded-xl object-contain bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] p-1 shrink-0"
                  />
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-[#111113] dark:text-[#F7F6F3] truncate">
                      {comp.name}
                    </h4>
                    <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block font-mono">
                      {comp.phone} • {comp.governorate}
                    </span>
                    <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] truncate block mt-0.5">
                      {comp.email}
                    </span>
                    {comp.legalMetadata && (
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono block mt-0.5">
                        {comp.legalMetadata.rneNumber ? `RNE: ${comp.legalMetadata.rneNumber}` : ''}
                        {comp.legalMetadata.rneNumber && comp.legalMetadata.agreementAccepted ? ' · ' : ''}
                        {comp.legalMetadata.agreementAccepted ? 'اتفاقية البائع ✓' : ''}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDeleteError('');
                    setDeleteConfirmModal({
                      isOpen: true,
                      step: 1,
                      type: 'partner',
                      id: comp.id,
                      title: comp.name,
                    });
                  }}
                  className="p-2 rounded-xl bg-red-500/10 text-red-600 hover:bg-red-500/20 cursor-pointer"
                  title="حذف هذا الشريك نهائياً"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 6: Banners & Promos */}
      {activeTab === 'banners' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black">العروض والبانرات الإعلانية</h3>
              <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">تظهر البانرات النشطة مباشرة في أعلى واجهة المتجر الرئيسية</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEntityModalError('');
                setShowAddBannerModal(true);
              }}
              className="px-3.5 py-2 rounded-2xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>+ إضافة بانر</span>
            </button>
          </div>

          <div className="space-y-3">
            {banners.map(b => (
              <div
                key={b.id}
                className="p-3.5 rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3"
              >
                {/* Banner Preview */}
                <div className={`rounded-2xl bg-gradient-to-r ${b.bgGradient || 'from-[#FF6B00] via-[#F97316] to-[#E05E00]'} text-white p-3 shadow-xs flex items-center justify-between gap-2`}>
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-white" />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-black uppercase bg-white text-[#FF6B00] px-2 py-0.5 rounded-full">
                          {b.tag}
                        </span>
                        <span className="text-xs font-black">{b.title}</span>
                      </div>
                      <p className="text-[10px] text-white/90 mt-0.5">{b.subtitle}</p>
                    </div>
                  </div>
                </div>

                {/* Banner Actions */}
                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        setTabActionError('');
                        const res = await toggleBannerActive(b.id);
                        if (!res.ok) setTabActionError(res.error || 'تعذر تحديث حالة البانر على الخادم.');
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        b.active ? 'bg-emerald-500/20 text-emerald-600' : 'bg-[#EBE7DF] dark:bg-[#23232A] text-[#7A756D] dark:text-[#8E8980]'
                      }`}
                    >
                      {b.active ? 'نشط بالواجهة ✓' : 'معطل'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteConfirmModal({
                        isOpen: true,
                        step: 1,
                        type: 'banner',
                        id: b.id,
                        title: b.title,
                      });
                    }}
                    className="p-1.5 rounded-xl text-red-600 hover:bg-red-500/10 cursor-pointer"
                    title="حذف هذا البانر نهائياً"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 7: Orders & Sales */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7A756D] dark:text-[#8E8980] absolute right-3 top-3" />
              <input
                type="text"
                placeholder="ابحث برقم التتبع أو اسم الحريف أو الهاتف..."
                value={orderSearch}
                onChange={e => setOrderSearch(e.target.value)}
                className="w-full text-xs py-2.5 pr-9 pl-3 rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] bg-[#F3F1EC] dark:bg-[#18181D] text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void triggerOrdersSync(false)}
                disabled={ordersSyncing}
                className="px-3 py-2.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-[#5A5854] dark:text-[#B5B0A8] hover:border-[#FF6B00] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                title="تحديث الطلبات من الخادم"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#FF6B00] ${ordersSyncing ? 'animate-spin' : ''}`} />
                <span>{ordersSyncing ? 'جارٍ المزامنة...' : 'تحديث'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAddManualOrderModal(true)}
                className="px-3.5 py-2.5 rounded-2xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer active:scale-95 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>+ تسجيل طلب يدوي</span>
              </button>

              <button
                type="button"
                onClick={exportOrdersCSV}
                className="p-2.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
                title="تصدير CSV"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>

          {lastOrdersSyncAt && !ordersSyncError && (
            <div className="flex items-center justify-between text-[11px] text-[#7A756D] dark:text-[#8E8980] px-1">
              <span>متزامن مع الخادم المركزي • آخر تحديث: <strong className="font-mono">{new Date(lastOrdersSyncAt).toLocaleTimeString('ar-TN')}</strong></span>
            </div>
          )}

          {ordersSyncError && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{ordersSyncError}</span>
              </div>
              <button
                type="button"
                onClick={() => void triggerOrdersSync(false)}
                className="underline cursor-pointer shrink-0"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {/* Status & Payment Status Filters */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {[
                { id: 'all', label: 'كافة الحالات' },
                { id: 'new', label: 'طلب جديد' },
                { id: 'awaiting_seller_confirmation', label: 'بانتظار تأكيد البائع' },
                { id: 'seller_confirmed', label: 'تم تأكيد التوفر' },
                { id: 'buyer_confirmed', label: 'تم تأكيد المشتري' },
                { id: 'under_confirmation', label: 'قيد التأكيد الهاتفي' },
                { id: 'preparing', label: 'قيد التنسيق والتوصيل' },
                { id: 'out_for_delivery', label: 'خرج للتسليم' },
                { id: 'delivered', label: 'تم التسليم' },
                { id: 'cancelled', label: 'ملغى' },
              ].map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setOrderStatusFilter(st.id)}
                  className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer ${
                    orderStatusFilter === st.id
                      ? 'bg-[#111113] dark:bg-[#F7F6F3] text-white dark:text-[#111113]'
                      : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <select
              value={orderPaymentFilter}
              onChange={(e) => setOrderPaymentFilter(e.target.value)}
              className="text-xs py-1.5 px-3 rounded-xl border border-[#E6E2D8] dark:border-[#23232A] bg-[#F3F1EC] dark:bg-[#18181D] text-[#111113] dark:text-[#F7F6F3] font-bold cursor-pointer shrink-0"
              aria-label="Payment Status Filter"
            >
              <option value="all">كل حالات الدفع</option>
              <option value="Paid">مدفوع (Paid)</option>
              <option value="Cash on Delivery">الدفع عند الاستلام</option>
              <option value="Awaiting Bank Transfer">بانتظار التحويل</option>
              <option value="Payment Verification">قيد مراجعة الوصل</option>
              <option value="Pending Payment">بانتظار الدفع</option>
              <option value="Payment Failed">فشل الدفع</option>
              <option value="Cancelled">ملغى (Cancelled)</option>
              <option value="Refunded">مسترجع (Refunded)</option>
            </select>
          </div>

          {orderStatusSuccess && (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{orderStatusSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setOrderStatusSuccess(null)}
                className="text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {orderStatusError && (
            <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{orderStatusError}</span>
              </div>
              <button
                type="button"
                onClick={() => setOrderStatusError(null)}
                className="text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Orders Cards */}
          <div className="space-y-3">
            {filteredOrders.length === 0 ? (
              <div className="p-8 text-center bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl border border-[#E6E2D8] dark:border-[#23232A] text-xs text-[#7A756D] dark:text-[#8E8980]">
                لا توجد طلبات مطابقة للبحث أو الفلتر
              </div>
            ) : (
              filteredOrders.map(o => {
                const shipAllowed = canOrderShipClient(o);
                return (
                <div
                  key={o.id}
                  className="p-4 rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black font-mono bg-white dark:bg-[#141418] px-2.5 py-1 rounded-xl border border-[#E6E2D8] dark:border-[#23232A]">
                        {o.trackingNumber}
                      </span>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getPaymentStatusTone(o.paymentStatus)}`}>
                        {(t.payments.statuses as Record<string, string>)[o.paymentStatus] || o.paymentStatus}
                      </span>
                      <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-mono">
                        {new Date(o.createdAt).toLocaleDateString('ar-TN')}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-[#FF6B00] font-mono tabular-nums">
                        {o.totalAmount.toFixed(3)} {o.currency || 'د.ت'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError('');
                          setDeleteConfirmModal({
                            isOpen: true,
                            step: 1,
                            type: 'order',
                            id: o.id,
                            title: `الطلب ${o.trackingNumber} (${o.customerName})`,
                          });
                        }}
                        className="p-1.5 rounded-lg text-[#7A756D] dark:text-[#8E8980] hover:text-red-600 hover:bg-red-500/10 cursor-pointer"
                        title="حذف هذا الطلب نهائياً"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="text-xs space-y-1 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">المشتري: {o.customerName}</span>
                      <a href={`tel:${o.customerPhone}`} dir="ltr" className="font-mono text-[#FF6B00] hover:underline">
                        {o.customerPhone}
                      </a>
                    </div>
                    <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                      {o.shippingAddress?.governorate ? `ولاية ${getGovernorateName(o.shippingAddress.governorate, language)}` : ''}
                      {(o.shippingAddress?.delegation || o.shippingAddress?.city) ? ` • ${o.shippingAddress.delegation || o.shippingAddress.city}` : ''}
                      {o.shippingAddress?.street ? ` • ${o.shippingAddress.street}` : ''} • وسيلة الدفع: <strong className="font-mono">{o.paymentMethod}</strong>
                      {o.paymentReference && <> • المرجع: <strong className="font-mono">{o.paymentReference}</strong></>}
                    </p>

                    {/* Linked Products + Product Location + Admin-Only Original Seller Brokerage Details */}
                    {Array.isArray(o.items) && o.items.length > 0 && (
                      <div className="space-y-2 pt-2">
                        {o.items.map((it, idx) => {
                          const linkedProd = products.find((p) => p.id === it.productId);
                          const linkedComp = companies.find(
                            (c) => c.id === (it.companyId || linkedProd?.companyId)
                          );
                          const privSeller = it.privateSellerSnapshot || linkedProd?.privateSellerInfo;
                          const prodGovId =
                            it.productGovernorate ||
                            linkedProd?.governorate ||
                            privSeller?.governorate ||
                            linkedComp?.governorate ||
                            '';
                          const prodDel =
                            it.productDelegation ||
                            linkedProd?.delegation ||
                            privSeller?.delegation ||
                            '';
                          const effSellerType = it.sellerType || linkedProd?.sellerType || 'company';
                          const sellerTypeText =
                            effSellerType === 'citizen'
                              ? 'مواطن بائع فردي'
                              : effSellerType === 'store'
                              ? 'متجر'
                              : effSellerType === 'distributor'
                              ? 'موزع'
                              : 'شركة';
                          const sellerDisplayName =
                            privSeller?.sellerName ||
                            linkedComp?.name ||
                            it.companyName ||
                            'NIAPOLOR';
                          const sellerContactPhone =
                            privSeller?.sellerPhone || linkedComp?.phone || '';
                          const cleanWaDigits = sellerContactPhone.replace(/\D/g, '');
                          const itemImg =
                            it.productImage ||
                            linkedProd?.images?.[0] ||
                            '/assets/images/niapolor-badge.webp';
                          const prodTitle =
                            typeof it.productName === 'string'
                              ? it.productName
                              : it.productName?.ar || it.productName?.fr || it.productName?.en || it.productId;
                          const effCondition = it.condition || linkedProd?.condition;
                          const effInvLoc =
                            it.inventoryLocation ||
                            linkedProd?.inventoryLocation ||
                            (effSellerType === 'citizen' ? 'original_seller' : 'niapolor_warehouse');
                          const effNegotiable =
                            typeof it.priceNegotiable === 'boolean'
                              ? it.priceNegotiable
                              : linkedProd?.priceNegotiable;

                          return (
                            <div
                              key={`${o.id}_it_${idx}`}
                              className="p-2.5 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <img
                                    src={itemImg}
                                    alt={prodTitle}
                                    referrerPolicy="no-referrer"
                                    onError={handleStoreImageError}
                                    onLoad={handleStoreImageLoad}
                                    className="w-11 h-11 rounded-xl object-contain bg-[#FAF9F7] dark:bg-[#0D0D10] border border-[#E6E2D8] dark:border-[#23232A] shrink-0 p-0.5"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-[#FF6B00] font-mono">{it.quantity}×</span>
                                      <span className="font-bold text-[#111113] dark:text-[#F7F6F3] truncate max-w-[230px]">
                                        {prodTitle}
                                      </span>
                                      {effCondition && (
                                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-black/5 dark:bg-white/10">
                                          {effCondition === 'used' ? 'مستعمل' : 'جديد'}
                                        </span>
                                      )}
                                      {effNegotiable && (
                                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                          السعر قابل للتفاوض
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">
                                      موقع المنتج:{' '}
                                      <strong>
                                        {prodGovId ? `ولاية ${getGovernorateName(prodGovId, 'ar')}` : 'غير محدد'}
                                        {prodDel ? ` — ${prodDel}` : ''}
                                      </strong>{' '}
                                      •{' '}
                                      {effInvLoc === 'original_seller' ? 'لدى البائع الأصلي' : 'مستودع NIAPOLOR'}
                                    </p>
                                  </div>
                                </div>

                                <span className="font-mono font-black text-xs text-[#111113] dark:text-[#F7F6F3] shrink-0">
                                  {(it.unitPrice || 0).toFixed(3)} د.ت
                                </span>
                              </div>

                              {/* Admin-Only Original Seller Contact Box */}
                              <div className="p-2 rounded-xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#262630] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="px-1.5 py-0.5 rounded-md bg-[#FF6B00]/15 text-[#FF6B00] text-[9px] font-black">
                                      بيانات البائع الأصلي (للمسؤول فقط)
                                    </span>
                                    <span className="font-bold text-[#111113] dark:text-[#F7F6F3]">
                                      {sellerDisplayName}
                                    </span>
                                    <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">
                                      ({sellerTypeText})
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-[#6B665F] dark:text-[#9A958E] truncate">
                                    {privSeller?.approximateAddress || linkedComp?.address || 'بدون عنوان إضافي'}
                                    {privSeller?.lastAvailabilityConfirmedAt &&
                                      ` • آخر تأكيد توفر: ${privSeller.lastAvailabilityConfirmedAt}`}
                                  </p>
                                </div>

                                {sellerContactPhone && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <a
                                      href={`tel:${sellerContactPhone.replace(/[^+\d]/g, '')}`}
                                      dir="ltr"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF6B00] hover:bg-[#E05E00] text-white text-[10px] font-bold"
                                    >
                                      <Phone className="w-3 h-3" />
                                      <span>{sellerContactPhone}</span>
                                    </a>
                                    {cleanWaDigits && (
                                      <a
                                        href={`https://wa.me/${cleanWaDigits.startsWith('216') ? cleanWaDigits : `216${cleanWaDigits}`}?text=${encodeURIComponent(
                                          `مرحباً ${sellerDisplayName}، معك إدارة NIAPOLOR بخصوص طلب جديد #${o.trackingNumber} على منتج "${prodTitle}" بسعر ${(it.unitPrice || 0).toFixed(3)} د.ت. هل المنتج متوفر حالياً؟`
                                        )}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                        <span>واتساب البائع</span>
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {o.notes && (
                      <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] italic">
                        ملاحظة: {o.notes}
                      </p>
                    )}
                  </div>

                  {!shipAllowed && (
                    <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                      <span>{t.payments.shippingBlockedUnpaid}</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('payment_management')}
                        className="text-[11px] font-black text-[#FF6B00] hover:underline shrink-0 cursor-pointer"
                      >
                        مراجعة وتأكيد الدفع ←
                      </button>
                    </div>
                  )}

                  {/* Quick Brokerage Workflow & Status Selection */}
                  <div className="pt-2 border-t border-[#E6E2D8] dark:border-[#23232A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          setOrderStatusError(null);
                          setOrderStatusSuccess(null);
                          const res = await updateOrderStatus(
                            o.id,
                            'awaiting_seller_confirmation',
                            'تم تعليق الطلب بانتظار تأكيد توفر المنتج والسعر من البائع الأصلي'
                          );
                          if (!res.ok) setOrderStatusError(res.error || 'تعذر تحديث حالة الطلب');
                          else setOrderStatusSuccess(`تم تعليق الطلب ${o.trackingNumber} بانتظار تأكيد البائع`);
                        }}
                        className="px-2 py-1 rounded-lg bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold cursor-pointer"
                      >
                        تعليق بانتظار البائع
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setOrderStatusError(null);
                          setOrderStatusSuccess(null);
                          const res = await updateOrderStatus(
                            o.id,
                            'seller_confirmed',
                            'تم التواصل مع البائع وتأكيد توفر المنتج والسعر'
                          );
                          if (!res.ok) setOrderStatusError(res.error || 'تعذر تحديث حالة الطلب');
                          else setOrderStatusSuccess(`تم تأكيد توفر المنتج للطلب ${o.trackingNumber}`);
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold cursor-pointer"
                      >
                        تأكيد توفر المنتج
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setOrderStatusError(null);
                          setOrderStatusSuccess(null);
                          const res = await updateOrderStatus(
                            o.id,
                            'buyer_confirmed',
                            'تم تأكيد الطلب النهائي مع المشتري'
                          );
                          if (!res.ok) setOrderStatusError(res.error || 'تعذر تحديث حالة الطلب');
                          else setOrderStatusSuccess(`تم تأكيد الطلب ${o.trackingNumber} مع المشتري`);
                        }}
                        className="px-2 py-1 rounded-lg bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-bold cursor-pointer"
                      >
                        تأكيد مع المشتري
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980]">حالة الطلب:</span>
                      <select
                        value={o.status}
                        onChange={async e => {
                          const targetStatus = e.target.value as OrderStatus;
                          setOrderStatusError(null);
                          setOrderStatusSuccess(null);
                          if (targetStatus === 'cancelled' && o.status !== 'cancelled') {
                            setCancelReasonInput('');
                            setCancelOrderPrompt({ orderId: o.id, trackingNumber: o.trackingNumber });
                            return;
                          }
                          const res = await updateOrderStatus(o.id, targetStatus);
                          if (!res.ok) {
                            setOrderStatusError(res.error || t.payments.shippingBlockedUnpaid);
                          } else {
                            setOrderStatusSuccess(`تم تحديث حالة الطلب ${o.trackingNumber} إلى ${targetStatus}`);
                          }
                        }}
                        className="text-xs py-1 px-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-bold text-[#111113] dark:text-[#F7F6F3] cursor-pointer"
                      >
                        <option value="new" className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">طلب جديد</option>
                        <option value="awaiting_seller_confirmation" className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">بانتظار تأكيد البائع</option>
                        <option value="seller_confirmed" className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">تم تأكيد توفر المنتج</option>
                        <option value="under_confirmation" className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">قيد التأكيد الهاتفي</option>
                        <option value="buyer_confirmed" className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">تم تأكيد الطلب مع المشتري</option>
                        <option value="preparing" disabled={!shipAllowed} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">قيد التنسيق والتوصيل</option>
                        <option value="out_for_delivery" disabled={!shipAllowed} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">خرج للتسليم</option>
                        <option value="delivered" disabled={!shipAllowed} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">تم التسليم</option>
                        <option value="cancelled" className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">تم إلغاء الطلب</option>
                      </select>
                    </div>
                  </div>
                </div>
                );
              })
            )}
          </div>

          {cancelOrderPrompt && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
              onClick={() => setCancelOrderPrompt(null)}
            >
              <div
                className="w-full max-w-md rounded-3xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] p-5 space-y-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <h4 className="text-sm font-black">
                  تأكيد إلغاء الطلب ({cancelOrderPrompt.trackingNumber})
                </h4>
                <p className="text-xs text-[#5A5854] dark:text-[#B5B0A8]">
                  سيتم إلغاء الطلب وإرجاع الكميات المخصومة إلى المخزون تلقائياً لمرة واحدة وتسجيل ذلك في سجل المخزون.
                </p>
                <textarea
                  rows={3}
                  value={cancelReasonInput}
                  onChange={(e) => setCancelReasonInput(e.target.value)}
                  placeholder="سبب الإلغاء (اختياري)..."
                  className="w-full text-xs p-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCancelOrderPrompt(null)}
                    className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] text-xs font-bold cursor-pointer"
                  >
                    تراجع
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const target = cancelOrderPrompt;
                      const reason = cancelReasonInput.trim() || 'Cancelled by admin';
                      setCancelOrderPrompt(null);
                      const res = await updateOrderStatus(target.orderId, 'cancelled', reason, reason);
                      if (!res.ok) {
                        setOrderStatusError(res.error || 'تعذر إلغاء الطلب');
                      } else {
                        setOrderStatusSuccess(`تم إلغاء الطلب ${target.trackingNumber} وإرجاع المخزون بنجاح ✓`);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                  >
                    تأكيد الإلغاء وإرجاع المخزون
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 9: Live Support Chat & Reply Customization */}
      {activeTab === 'support_chat' && <SupportChatTab />}

      {/* ========================================================= */}
      {/* 5. Modals for Adding Entities */}
      {/* ========================================================= */}

      {/* Modal: Add/Edit Product */}
      {showAddProdModal && (
        <div
          onClick={() => {
            if (!entitySaving) {
              setEntityModalError('');
              setShowAddProdModal(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-2xl bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div>
                <h3 className="text-sm font-black">
                  {editingProd ? 'تعديل بيانات المنتج' : '+ إضافة منتج جديد للكاتالوج'}
                </h3>
                <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
                  يدعم الشركات، المتاجر، الموزعين، والمواطنين البائعين عبر وساطة NIAPOLOR
                </p>
              </div>
              <button
                type="button"
                disabled={entitySaving}
                onClick={() => {
                  setEntityModalError('');
                  setShowAddProdModal(false);
                }}
                className="p-1.5 rounded-full text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4">
              {/* 1. Seller Type Selector */}
              <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-black flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>نوع البائع *</span>
                  </label>
                  <span className="text-[10px] font-bold text-[#7A756D] dark:text-[#8E8980]">
                    {prodSellerType === 'citizen'
                      ? 'وضع الوساطة: تبقى بيانات المواطن سرية للإدارة فقط'
                      : 'مرتبط بشركة أو متجر شريك في NIAPOLOR'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'citizen', label: 'مواطن بائع فردي', sub: 'وساطة خاصة' },
                      { id: 'store', label: 'متجر', sub: 'نقطة بيع' },
                      { id: 'company', label: 'شركة', sub: 'مؤسسة / مصنع' },
                      { id: 'distributor', label: 'موزع', sub: 'توزيع جهوي' },
                    ] as Array<{ id: SellerType; label: string; sub: string }>
                  ).map((opt) => {
                    const isSelected = prodSellerType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSellerTypeChange(opt.id)}
                        className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#FF6B00] bg-[#FF6B00]/10 text-[#FF6B00] shadow-xs'
                            : 'border-[#D6D0C4] dark:border-[#2A2A34] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] hover:border-[#FF6B00]/50'
                        }`}
                      >
                        <div className="text-xs font-black">{opt.label}</div>
                        <div className="text-[10px] opacity-75">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>

                {prodSellerType !== 'citizen' && (
                  <div className="pt-1 space-y-2">
                    <div className="space-y-1">
                      <label className="text-xs font-bold block">الشركة المصنعة أو الموزعة</label>
                      <select
                        value={prodCompanyId}
                        onChange={e => setProdCompanyId(e.target.value)}
                        className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                      >
                        {companies.map(c => (
                          <option key={c.id} value={c.id} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">{c.name}</option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowOptionalSellerFields(prev => !prev)}
                      className="text-[11px] font-bold text-[#FF6B00] hover:underline cursor-pointer flex items-center gap-1"
                    >
                      <Lock className="w-3 h-3" />
                      <span>
                        {showOptionalSellerFields
                          ? 'إخفاء بيانات صاحب المنتج / التواصل المباشر (اختياري)'
                          : '+ تسجيل بيانات صاحب المنتج / التواصل المباشر (اختياري)'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* 2. Private Product Owner Data (Admin-Only — NEVER Public) */}
              {(prodSellerType === 'citizen' || showOptionalSellerFields) && (
                <div className="p-3.5 rounded-2xl bg-amber-500/5 border border-amber-500/30 space-y-3">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5">
                      <h4 className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>بيانات صاحب المنتج (خاصة بالإدارة فقط — لا تظهر للعامة)</span>
                      </h4>
                      <p className="text-[10px] text-[#7A756D] dark:text-[#A5A097]">
                        لا تُعرض هذه المعلومات أبداً في واجهة المشتري أو الكتالوج العام، وتُستخدم فقط للتنسيق وإتمام الوساطة.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold block">
                        اسم صاحب المنتج {prodSellerType === 'citizen' ? '*' : '(اختياري)'}
                      </label>
                      <input
                        type="text"
                        required={prodSellerType === 'citizen'}
                        value={prodSellerName}
                        onChange={e => setProdSellerName(e.target.value)}
                        placeholder="الاسم الكامل لصاحب المنتج..."
                        className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] outline-none focus:border-[#FF6B00]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold block">
                        رقم هاتف البائع {prodSellerType === 'citizen' ? '*' : '(اختياري)'}
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        required={prodSellerType === 'citizen'}
                        value={prodSellerPhone}
                        onChange={e => setProdSellerPhone(e.target.value)}
                        placeholder="+216 21 511 162 أو 21511162"
                        className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono outline-none focus:border-[#FF6B00]"
                      />
                      {prodSellerPhone.trim() && (
                        <p
                          className={`text-[10px] font-bold ${
                            normalizeTunisianPhone(prodSellerPhone).valid
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {normalizeTunisianPhone(prodSellerPhone).valid
                            ? `✓ رقم تونسي صالح: ${normalizeTunisianPhone(prodSellerPhone).normalized}`
                            : 'صيغة غير مكتملة — أدخل 8 أرقام تونسية صالحة'}
                        </p>
                      )}
                    </div>
                  </div>

                  <SearchableTunisianLocation
                    governorate={prodSellerGov}
                    delegation={prodSellerDelegation}
                    govLabel={`ولاية البائع ${prodSellerType === 'citizen' ? '*' : ''}`}
                    delegationLabel="معتمدية البائع"
                    required={prodSellerType === 'citizen'}
                    onChange={({ governorate, delegation }) => {
                      const prevSellerGov = prodSellerGov;
                      setProdSellerGov(governorate);
                      setProdSellerDelegation(delegation);
                      if (!editingProd && prodGov === prevSellerGov) {
                        setProdGov(governorate);
                        setProdDelegation(delegation);
                      }
                    }}
                  />

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">العنوان التقريبي للمنتج (خاص بالإدارة)</label>
                    <input
                      type="text"
                      value={prodSellerApproxAddress}
                      onChange={e => setProdSellerApproxAddress(e.target.value)}
                      placeholder="مثال: حي النصر 2 قرب محطة الحافلات..."
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] outline-none focus:border-[#FF6B00]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold block">تاريخ تسجيل المنتج</label>
                      <input
                        type="date"
                        value={prodSellerRegisteredAt}
                        onChange={e => setProdSellerRegisteredAt(e.target.value)}
                        className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono outline-none focus:border-[#FF6B00]"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold block">آخر تأكيد للتوفر</label>
                        <button
                          type="button"
                          onClick={() => setProdSellerLastConfirmedAt(new Date().toISOString().slice(0, 10))}
                          className="text-[10px] font-bold text-[#FF6B00] hover:underline cursor-pointer"
                        >
                          تأكيد اليوم
                        </button>
                      </div>
                      <input
                        type="date"
                        value={prodSellerLastConfirmedAt}
                        onChange={e => setProdSellerLastConfirmedAt(e.target.value)}
                        className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono outline-none focus:border-[#FF6B00]"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-[#141418] border border-amber-500/30 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prodSellerApproved}
                      onChange={e => setProdSellerApproved(e.target.checked)}
                      className="mt-0.5 accent-[#FF6B00] w-4 h-4 shrink-0 cursor-pointer"
                    />
                    <div className="space-y-0.5">
                      <span className="text-xs font-black block">
                        موافقة البائع على العرض عبر وساطة NIAPOLOR
                      </span>
                      <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] block">
                        {prodSellerApproved
                          ? 'مفعّل — يُسمح بعرض المنتج للعامة ضمن منصة NIAPOLOR.'
                          : 'غير مفعّل — سيبقى المنتج محفوظاً للإدارة كمسودة ولن يظهر للمشترين حتى تفعيل الموافقة.'}
                      </span>
                    </div>
                  </label>
                </div>
              )}

              {/* 3. Basic Product Information (All Original Fields Preserved) */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold block">اسم المنتج بالعربية *</label>
                  <input
                    type="text"
                    required
                    value={prodNameAr}
                    onChange={e => setProdNameAr(e.target.value)}
                    placeholder="مثال: مثقاب احترافي لاسلكي 20V..."
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold block">اسم المنتج بالفرنسية (اختياري)</label>
                  <input
                    type="text"
                    value={prodNameFr}
                    onChange={e => setProdNameFr(e.target.value)}
                    placeholder="Ex: Perceuse Sans Fil 20V..."
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">السعر (د.ت) *</label>
                    <input
                      type="number"
                      step="0.001"
                      required
                      value={prodPrice}
                      onChange={e => setProdPrice(e.target.value)}
                      placeholder="345.000"
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">السعر قبل التخفيض (اختياري)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={prodOriginalPrice}
                      onChange={e => setProdOriginalPrice(e.target.value)}
                      placeholder="420.000"
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">القسم / التصنيف *</label>
                    <select
                      value={prodCategory}
                      onChange={e => setProdCategory(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                    >
                      {(() => {
                        const mains = sortCategories(categories.filter((c) => c.id !== 'all' && !c.parentId));
                        const hasCurrent = categories.some((c) => c.id === prodCategory);
                        return (
                          <>
                            {!hasCurrent && prodCategory && (
                              <option value={prodCategory}>{prodCategory}</option>
                            )}
                            {mains.map((main) => {
                              const subs = sortCategories(categories.filter((s) => s.parentId === main.id));
                              return (
                                <React.Fragment key={main.id}>
                                  <option
                                    value={main.id}
                                    className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold"
                                  >
                                    {main.icon ? `${main.icon} ` : ''}{main.labels?.ar || main.label}
                                  </option>
                                  {subs.map((sub) => (
                                    <option
                                      key={sub.id}
                                      value={sub.id}
                                      className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]"
                                    >
                                      {'\u00A0\u00A0↳ '} {sub.labels?.ar || sub.label}
                                    </option>
                                  ))}
                                </React.Fragment>
                              );
                            })}
                          </>
                        );
                      })()}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      {prodInventoryLocation === 'original_seller' || prodSellerType === 'citizen'
                        ? 'الكمية المتوفرة (لدى البائع)'
                        : 'الكمية المتوفرة بالمخزون'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={prodStock}
                      onChange={e => {
                        const val = e.target.value;
                        setProdStock(val);
                        if (!editingProd || prodSellerConfirmedQty === prodStock) {
                          setProdSellerConfirmedQty(val);
                        }
                      }}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Product Condition, Availability & Inventory Location */}
              <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
                <h4 className="text-xs font-black flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>حالة المنتج والتوفر والمخزون</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">حالة المنتج</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'new', label: 'جديد' },
                          { id: 'used', label: 'مستعمل' },
                        ] as Array<{ id: ProductCondition; label: string }>
                      ).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setProdCondition(opt.id)}
                          className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                            prodCondition === opt.id
                              ? 'border-[#FF6B00] bg-[#FF6B00]/10 text-[#FF6B00]'
                              : 'border-[#D6D0C4] dark:border-[#2A2A34] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">هل السعر قابل للتفاوض؟</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setProdPriceNegotiable(true)}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                          prodPriceNegotiable
                            ? 'border-[#FF6B00] bg-[#FF6B00]/10 text-[#FF6B00]'
                            : 'border-[#D6D0C4] dark:border-[#2A2A34] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]'
                        }`}
                      >
                        نعم
                      </button>
                      <button
                        type="button"
                        onClick={() => setProdPriceNegotiable(false)}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                          !prodPriceNegotiable
                            ? 'border-[#FF6B00] bg-[#FF6B00]/10 text-[#FF6B00]'
                            : 'border-[#D6D0C4] dark:border-[#2A2A34] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]'
                        }`}
                      >
                        لا (سعر ثابت)
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">حالة التوفر</label>
                    <select
                      value={prodAvailabilityStatus}
                      onChange={e => setProdAvailabilityStatus(e.target.value as ProductAvailabilityStatus)}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                    >
                      <option value="available">متوفر حاليًا</option>
                      <option value="needs_confirmation">يحتاج تأكيد من البائع</option>
                      <option value="out_of_stock">غير متوفر حالياً</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">مكان وجود المنتج الفعلي</label>
                    <select
                      value={prodInventoryLocation}
                      onChange={e => setProdInventoryLocation(e.target.value as ProductInventoryLocation)}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                    >
                      <option value="original_seller">موجود لدى البائع الأصلي</option>
                      <option value="niapolor_warehouse">موجود لدى مخزن NIAPOLOR</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#2A2A34] cursor-pointer">
                    <span className="text-xs font-bold">يتطلب تأكيد البائع قبل قبول الطلب؟</span>
                    <input
                      type="checkbox"
                      checked={prodRequiresSellerConfirmation}
                      onChange={e => setProdRequiresSellerConfirmation(e.target.checked)}
                      className="accent-[#FF6B00] w-4 h-4 shrink-0 cursor-pointer"
                    />
                  </label>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">الكمية المؤكدة لدى البائع</label>
                    <input
                      type="number"
                      min="0"
                      value={prodSellerConfirmedQty}
                      onChange={e => setProdSellerConfirmedQty(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono outline-none focus:border-[#FF6B00]"
                    />
                  </div>
                </div>
              </div>

              {/* 5. Delivery, Pickup & Product Governorate/Delegation */}
              <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-black flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>معلومات الموقع والتوصيل والاستلام</span>
                  </h4>
                  {(prodSellerType === 'citizen' || showOptionalSellerFields) && (
                    <button
                      type="button"
                      onClick={() => {
                        setProdGov(prodSellerGov);
                        setProdDelegation(prodSellerDelegation);
                      }}
                      className="text-[10px] font-bold text-[#FF6B00] hover:underline cursor-pointer"
                    >
                      نسخ موقع البائع
                    </button>
                  )}
                </div>

                <SearchableTunisianLocation
                  governorate={prodGov}
                  delegation={prodDelegation}
                  govLabel="الولاية الموجود بها المنتج *"
                  delegationLabel="المعتمدية الموجود بها المنتج"
                  required
                  onChange={({ governorate, delegation }) => {
                    setProdGov(governorate);
                    setProdDelegation(delegation);
                  }}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#2A2A34] cursor-pointer">
                    <span className="text-xs font-bold">التوصيل متاح؟</span>
                    <input
                      type="checkbox"
                      checked={prodDeliveryAvailable}
                      onChange={e => setProdDeliveryAvailable(e.target.checked)}
                      className="accent-[#FF6B00] w-4 h-4 shrink-0 cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#2A2A34] cursor-pointer">
                    <span className="text-xs font-bold">الاستلام المباشر متاح؟</span>
                    <input
                      type="checkbox"
                      checked={prodDirectPickupAvailable}
                      onChange={e => setProdDirectPickupAvailable(e.target.checked)}
                      className="accent-[#FF6B00] w-4 h-4 shrink-0 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">تكلفة التوصيل (د.ت — اختياري)</label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={prodDeliveryCost}
                      onChange={e => setProdDeliveryCost(e.target.value)}
                      placeholder="افتراضي المتجر"
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono outline-none focus:border-[#FF6B00]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">مدة التجهيز / التسليم (أيام)</label>
                    <input
                      type="number"
                      min="0"
                      value={prodPrepDays}
                      onChange={e => setProdPrepDays(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono outline-none focus:border-[#FF6B00]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold block">جهة تنفيذ التوصيل</label>
                    <select
                      value={prodDeliveryHandledBy}
                      onChange={e => setProdDeliveryHandledBy(e.target.value as DeliveryHandledBy)}
                      className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                    >
                      <option value="seller_coordinated">بالتنسيق مع البائع</option>
                      <option value="niapolor">عن طريق NIAPOLOR</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* 6. Product Images & Upload */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold block">روابط الصور المباشرة (JPEG / PNG / WebP — رابط في كل سطر)</label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={prodImgInspecting || !prodImagesText.trim()}
                      onClick={handleInspectProductImages}
                      className="px-2.5 py-1 rounded-lg bg-[#F3F1EC] dark:bg-[#18181D] hover:bg-[#FF6B00]/15 text-[11px] font-bold text-[#111113] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#23232A] cursor-pointer disabled:opacity-50"
                    >
                      {prodImgInspecting ? 'جارٍ الفحص...' : 'فحص الروابط'}
                    </button>
                    <label className={`px-2.5 py-1 rounded-lg bg-[#FF6B00]/10 hover:bg-[#FF6B00]/20 text-[11px] font-bold text-[#FF6B00] border border-[#FF6B00]/30 ${prodImgUploading ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}>
                      {prodImgUploading ? `جارٍ الرفع (${prodImgUploadProgress}%)` : '+ رفع صورة'}
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        disabled={prodImgUploading}
                        onChange={handleLocalImageUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {(prodImgUploading || prodImgUploadStage === 'done' || prodImgUploadError) && (
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] space-y-1.5 ${
                      prodImgUploadError
                        ? 'bg-red-500/5 border-red-500/30 text-red-700 dark:text-red-300'
                        : prodImgUploadStage === 'done'
                        ? 'bg-emerald-500/5 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-[#FF6B00]/5 border-[#FF6B00]/30 text-[#111113] dark:text-[#F7F6F3]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate">
                        {prodImgUploadError
                          ? `فشل رفع ${prodImgUploadFileName || 'الصورة'}`
                          : prodImgUploadStage === 'done'
                          ? `✓ تم رفع وحفظ ${prodImgUploadFileName || 'الصورة'} بشكل دائم`
                          : prodImgUploadStage === 'confirming'
                          ? `جارٍ تأكيد التخزين الدائم لـ ${prodImgUploadFileName || 'الصورة'}...`
                          : prodImgUploadStage === 'validating'
                          ? `جارٍ التحقق من الصيغة والحجم...`
                          : `جارٍ الرفع إلى التخزين السحابي: ${prodImgUploadFileName || 'صورة'}`}
                      </span>
                      <span className="font-mono font-bold shrink-0">
                        {prodImgUploadError ? 'خطأ' : `${prodImgUploadProgress}%`}
                      </span>
                    </div>

                    {!prodImgUploadError && (
                      <div className="w-full h-1.5 rounded-full bg-[#EBE7DF] dark:bg-[#23232A] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            prodImgUploadStage === 'done' ? 'bg-emerald-500' : 'bg-[#FF6B00]'
                          }`}
                          style={{ width: `${Math.max(4, Math.min(100, prodImgUploadProgress))}%` }}
                        />
                      </div>
                    )}

                    {prodImgUploadError && (
                      <p className="text-[10px] font-bold">{prodImgUploadError}</p>
                    )}

                    {prodImgUploadStage === 'done' && prodImgUploadInfo && (
                      <p className="text-[10px] opacity-85">
                        الصيغة: {prodImgUploadInfo.format} · الحجم: {formatBytesReadable(prodImgUploadInfo.sizeBytes)} · مزود التخزين: {prodImgUploadInfo.provider === 'cloudflare-r2' ? 'Cloudflare R2' : 'الخادم السحابي الدائم'}
                      </p>
                    )}
                  </div>
                )}

                <textarea
                  rows={2}
                  value={prodImagesText}
                  onChange={e => {
                    setProdImagesText(e.target.value);
                    setProdImgDomStatus({});
                  }}
                  placeholder="https://example.com/product.webp&#10;https://..."
                  dir="ltr"
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />

                {prodImagesText.split('\n').map(s => s.trim()).filter(Boolean).length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {prodImagesText.split('\n').map(s => s.trim()).filter(Boolean).map((rawLine, idx) => {
                      const norm = normalizeProductImageUrl(rawLine);
                      const previewUrl = norm.url || rawLine;
                      const domState = prodImgDomStatus[previewUrl];
                      const srvInfo = prodImgInspections[previewUrl] || prodImgInspections[rawLine];
                      const hasProblem = Boolean(norm.issue) || domState === 'error' || srvInfo?.ok === false;
                      return (
                        <div
                          key={`${idx}-${rawLine}`}
                          className={`p-2 rounded-xl border text-[11px] flex items-center gap-2.5 ${
                            hasProblem
                              ? 'bg-red-500/5 border-red-500/30 text-red-700 dark:text-red-300'
                              : 'bg-[#F3F1EC] dark:bg-[#18181D] border-[#E6E2D8] dark:border-[#23232A]'
                          }`}
                        >
                          <img
                            src={!norm.issue ? previewUrl : '/assets/images/niapolor-badge.webp'}
                            alt={`معاينة صورة ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            onLoad={(ev) => {
                              handleStoreImageLoad(ev);
                              if (
                                !norm.issue &&
                                ev.currentTarget.dataset.echoxFallback !== '1' &&
                                ev.currentTarget.getAttribute('src') !== '/assets/images/niapolor-badge.webp' &&
                                ev.currentTarget.naturalWidth > 0
                              ) {
                                setProdImgDomStatus(prev => (prev[previewUrl] === 'ok' ? prev : { ...prev, [previewUrl]: 'ok' }));
                              }
                            }}
                            onError={(ev) => {
                              handleStoreImageError(ev);
                              setProdImgDomStatus(prev => (prev[previewUrl] === 'error' ? prev : { ...prev, [previewUrl]: 'error' }));
                            }}
                            className="w-11 h-11 rounded-lg object-contain bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] shrink-0 p-0.5"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-mono text-[10px] truncate opacity-80" dir="ltr">
                              {rawLine.startsWith('data:image/')
                                ? '[صورة مرفوعة بصيغة Base64]'
                                : rawLine.startsWith('/api/media/products/')
                                ? `✓ رابط التخزين الدائم: ${rawLine}`
                                : rawLine}
                            </p>
                            {norm.issue ? (
                              <p className="font-bold text-[10px]">{norm.reason}</p>
                            ) : srvInfo?.ok === false ? (
                              <p className="font-bold text-[10px]">{srvInfo.error}</p>
                            ) : domState === 'error' ? (
                              <p className="font-bold text-[10px]">
                                تعذر تحميل الصورة — هذا الرابط ليس رابط صورة مباشر صالح (JPEG / PNG / WebP) أو الرابط مكسور. يرجى تحويله إلى رابط صورة مباشر أو رفع الصورة عبر زر «رفع صورة».
                              </p>
                            ) : srvInfo?.ok ? (
                              <p className="font-bold text-[10px] text-emerald-600 dark:text-emerald-400">
                                ✓ رابط صورة مباشر صالح ({srvInfo.format || 'صورة'})
                              </p>
                            ) : domState === 'ok' ? (
                              <p className="font-bold text-[10px] text-emerald-600 dark:text-emerald-400">
                                ✓ تمت معاينة الصورة بنجاح
                              </p>
                            ) : null}

                            {srvInfo?.suggestedImageUrl && (
                              <button
                                type="button"
                                onClick={() => replaceProdImageLine(rawLine, srvInfo.suggestedImageUrl!)}
                                className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                              >
                                استخدام رابط الصورة المباشر المستخرج تلقائياً
                              </button>
                            )}
                            {srvInfo?.httpsUpgradeUrl && (
                              <button
                                type="button"
                                onClick={() => replaceProdImageLine(rawLine, srvInfo.httpsUpgradeUrl!)}
                                className="px-2 py-0.5 rounded-md bg-[#FF6B00] hover:bg-[#E05E00] text-white text-[10px] font-bold cursor-pointer"
                              >
                                ترقية الرابط إلى HTTPS
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 7. Description & Featured Flag */}
              <div className="space-y-2">
                <div className="space-y-1">
                  <label className="text-xs font-bold block">الوصف والمواصفات</label>
                  <textarea
                    rows={2}
                    value={prodDescAr}
                    onChange={e => setProdDescAr(e.target.value)}
                    placeholder="أدخل تفاصيل ومميزات المنتج والضمان..."
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodFeatured}
                    onChange={e => setProdFeatured(e.target.checked)}
                    className="accent-[#FF6B00] w-4 h-4 cursor-pointer"
                  />
                  <span>عرض المنتج ضمن العروض المميزة (Featured)</span>
                </label>
              </div>

              {entityModalError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{entityModalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2D8] dark:border-[#23232A]">
                <button
                  type="button"
                  disabled={entitySaving}
                  onClick={() => {
                    setEntityModalError('');
                    setShowAddProdModal(false);
                  }}
                  className="px-4 py-2 text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={entitySaving}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60 active:scale-95"
                >
                  {entitySaving ? 'جارٍ الحفظ على الخادم...' : editingProd ? 'حفظ التعديلات' : 'إضافة المنتج فوراً'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Category */}
      {showAddCategoryModal && (
        <div
          onClick={closeCategoryModal}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <h3 className="text-sm font-black">
                {editingCategoryId ? 'تعديل القسم' : '+ إضافة قسم جديد'}
              </h3>
              <button
                type="button"
                disabled={entitySaving || catImgUploading}
                onClick={closeCategoryModal}
                className="p-1 rounded-full text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold block">اسم القسم بالعربية (AR) *</label>
                <input
                  type="text"
                  required
                  value={catLabel}
                  onChange={e => setCatLabel(e.target.value)}
                  placeholder="مثال: الأزياء والملابس..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold block">بالفرنسية (FR)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={catLabelFr}
                    onChange={e => setCatLabelFr(e.target.value)}
                    placeholder="Mode & Vêtements"
                    className="w-full text-xs p-2 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold block">بالإنجليزية (EN)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={catLabelEn}
                    onChange={e => setCatLabelEn(e.target.value)}
                    placeholder="Fashion & Apparel"
                    className="w-full text-xs p-2 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">القسم الرئيسي (اتركه فارغاً لقسم رئيسي)</label>
                <select
                  value={catParentId}
                  onChange={e => setCatParentId(e.target.value)}
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00]"
                >
                  <option value="">— قسم رئيسي —</option>
                  {sortCategories(
                    categories.filter(
                      (c) => c.id !== 'all' && !c.parentId && c.id !== editingCategoryId
                    )
                  ).map((main) => (
                    <option key={main.id} value={main.id}>
                      {main.icon ? `${main.icon} ` : ''}{main.labels?.ar || main.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-xs font-bold block">رمز الأيقونة (Emoji)</label>
                  <input
                    type="text"
                    value={catIcon}
                    onChange={e => setCatIcon(e.target.value)}
                    placeholder="🔧"
                    className="w-full text-sm p-2 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-center outline-none focus:border-[#FF6B00]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold block">ترتيب العرض</label>
                  <input
                    type="number"
                    min={0}
                    value={catOrder}
                    onChange={e => setCatOrder(e.target.value)}
                    placeholder="1"
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent text-center font-mono outline-none focus:border-[#FF6B00]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer select-none py-1">
                <input
                  type="checkbox"
                  checked={catVisible}
                  onChange={e => setCatVisible(e.target.checked)}
                  className="accent-[#FF6B00] w-4 h-4 rounded"
                />
                <span>إظهار القسم في المتجر</span>
              </label>

              <div className="space-y-1.5">
                <label className="text-xs font-bold block">صورة القسم (Image URL or Upload)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={catImageUrl}
                    onChange={e => {
                      setCatImageUrl(e.target.value);
                      setCatImgUploadError('');
                      setCatImgDomError(false);
                    }}
                    placeholder="https://example.com/category.jpg"
                    className="flex-1 min-w-0 text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                  />
                  <label className={`px-3 py-2.5 rounded-xl border border-[#FF6B00]/40 bg-[#FF6B00]/10 hover:bg-[#FF6B00]/20 text-[#FF6B00] text-[11px] font-bold shrink-0 transition-colors ${catImgUploading ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                    <span>{catImgUploading ? `${catImgUploadProgress}%` : 'رفع صورة'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                      disabled={catImgUploading || entitySaving}
                      onChange={handleCategoryImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {catImgUploadError && (
                  <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                    {catImgUploadError}
                  </p>
                )}

                {catImageUrl.trim() && (
                  <div className="space-y-1">
                    <div className="relative w-full aspect-[16/10] rounded-2xl overflow-hidden bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C]">
                      {!catImgDomError ? (
                        <>
                          <img
                            key={catImageUrl.trim()}
                            src={catImageUrl.trim()}
                            alt={catLabel || 'معاينة صورة القسم'}
                            referrerPolicy="no-referrer"
                            onLoad={(e) => {
                              const img = e.currentTarget;
                              if (img.naturalWidth === 0) setCatImgDomError(true);
                            }}
                            onError={() => setCatImgDomError(true)}
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/95 via-[#0B0B0D]/40 to-transparent"
                          />
                          <div className="relative z-10 h-full w-full px-3 pb-2.5 flex items-end justify-center text-center">
                            <span className="text-xs font-black text-white line-clamp-1">
                              {catLabel.trim() || 'اسم القسم'}
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="h-full w-full flex flex-col items-center justify-center text-center p-3 text-[11px] text-red-400 font-semibold gap-1">
                          <AlertTriangle className="w-4 h-4" />
                          <span>تعذر تحميل الصورة — تأكد من أنه رابط مباشر (JPG/PNG/WebP) أو استخدم زر الرفع.</span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={catImgUploading || entitySaving}
                      onClick={() => {
                        setCatImageUrl('');
                        setCatImgDomError(false);
                        setCatImgUploadError('');
                      }}
                      className="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      إزالة الصورة (العودة للأيقونة)
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">وصف القسم (اختياري)</label>
                <input
                  type="text"
                  value={catDesc}
                  onChange={e => setCatDesc(e.target.value)}
                  placeholder="مضخات ضغط عالي معتمدة..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              {entityModalError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{entityModalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={entitySaving || catImgUploading}
                  onClick={closeCategoryModal}
                  className="px-3 py-2 text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={entitySaving || catImgUploading}
                  className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60 active:scale-95"
                >
                  {entitySaving ? 'جارٍ الحفظ...' : editingCategoryId ? 'حفظ التعديلات' : 'حفظ القسم'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Partner */}
      {showAddPartnerModal && (
        <div
          onClick={() => { if (!entitySaving) { setEntityModalError(''); setShowAddPartnerModal(false); } }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <h3 className="text-sm font-black">+ إضافة شريك / علامة تجارية</h3>
              <button
                type="button"
                disabled={entitySaving}
                onClick={() => { setEntityModalError(''); setShowAddPartnerModal(false); }}
                className="p-1 rounded-full text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePartner} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold block">اسم الشركة / العلامة *</label>
                <input
                  type="text"
                  required
                  value={partnerName}
                  onChange={e => setPartnerName(e.target.value)}
                  placeholder="مثال: Tunis Outillage Pro..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">رقم الهاتف *</label>
                <input
                  type="text"
                  required
                  value={partnerPhone}
                  onChange={e => setPartnerPhone(e.target.value)}
                  placeholder="+216 71 000 000"
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={partnerEmail}
                  onChange={e => setPartnerEmail(e.target.value)}
                  placeholder="contact@company.tn"
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">رابط الشعار (Logo URL)</label>
                <input
                  type="text"
                  value={partnerLogo}
                  onChange={e => setPartnerLogo(e.target.value)}
                  placeholder="https://..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={partnerLegalForm}
                  onChange={e => setPartnerLegalForm(e.target.value)}
                  placeholder="الشكل (SARL...)"
                  className="w-full text-xs p-2 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={partnerRneNumber}
                  onChange={e => setPartnerRneNumber(e.target.value)}
                  placeholder="RNE"
                  className="w-full text-xs p-2 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={partnerTaxId}
                  onChange={e => setPartnerTaxId(e.target.value)}
                  placeholder="MF / Tax ID"
                  className="w-full text-xs p-2 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
              </div>

              <label className="flex items-start gap-2 p-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-[11px] leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={partnerAgreementAccepted}
                  onChange={e => {
                    setPartnerAgreementAccepted(e.target.checked);
                    if (e.target.checked) setEntityModalError('');
                  }}
                  className="mt-0.5 w-4 h-4 accent-[#FF6B00] shrink-0 cursor-pointer"
                />
                <span>
                  يؤكد الشريك موافقته على{' '}
                  <button
                    type="button"
                    onClick={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLegalPreviewTopic('seller_terms');
                    }}
                    className="font-bold text-[#FF6B00] underline cursor-pointer"
                  >
                    شروط البائعين والشركاء في NIAPOLOR
                  </button>
                  .
                </span>
              </label>

              {entityModalError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{entityModalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={entitySaving}
                  onClick={() => { setEntityModalError(''); setShowAddPartnerModal(false); }}
                  className="px-3 py-2 text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={entitySaving}
                  className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60 active:scale-95"
                >
                  {entitySaving ? 'جارٍ الحفظ...' : 'حفظ الشريك'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <LegalPreviewModal
        topic={legalPreviewTopic}
        onClose={() => setLegalPreviewTopic(null)}
      />

      {/* Modal: Add Banner */}
      {showAddBannerModal && (
        <div
          onClick={() => { if (!entitySaving) { setEntityModalError(''); setShowAddBannerModal(false); } }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <h3 className="text-sm font-black">+ إضافة بانر ترويجي</h3>
              <button
                type="button"
                disabled={entitySaving}
                onClick={() => { setEntityModalError(''); setShowAddBannerModal(false); }}
                className="p-1 rounded-full text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBanner} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold block">الشارة النصية (Tag)</label>
                <input
                  type="text"
                  value={bannerTag}
                  onChange={e => setBannerTag(e.target.value)}
                  placeholder="عروض حصرية / تخفيضات الموسم..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">العنوان الترويجي *</label>
                <input
                  type="text"
                  required
                  value={bannerTitle}
                  onChange={e => setBannerTitle(e.target.value)}
                  placeholder="تخفيضات خاصة على معدات الورشات..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">الوصف الإضافي</label>
                <input
                  type="text"
                  value={bannerSubtitle}
                  onChange={e => setBannerSubtitle(e.target.value)}
                  placeholder="شحن سريع لكافة الـ24 ولاية والدفع عند الاستلام..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              {entityModalError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{entityModalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={entitySaving}
                  onClick={() => { setEntityModalError(''); setShowAddBannerModal(false); }}
                  className="px-3 py-2 text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={entitySaving}
                  className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60 active:scale-95"
                >
                  {entitySaving ? 'جارٍ الحفظ...' : 'حفظ البانر'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Manual Order */}
      {showAddManualOrderModal && (
        <div
          onClick={() => { if (!entitySaving) { setEntityModalError(''); setShowAddManualOrderModal(false); } }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <h3 className="text-sm font-black">+ تسجيل طلب يدوي (هاتف / واتساب)</h3>
              <button
                type="button"
                disabled={entitySaving}
                onClick={() => { setEntityModalError(''); setShowAddManualOrderModal(false); }}
                className="p-1 rounded-full text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManualOrder} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold block">اسم الحريف *</label>
                <input
                  type="text"
                  required
                  value={manualCustName}
                  onChange={e => setManualCustName(e.target.value)}
                  placeholder="مثال: منير الطرابلسي..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">رقم الهاتف *</label>
                <input
                  type="text"
                  required
                  value={manualCustPhone}
                  onChange={e => setManualCustPhone(e.target.value)}
                  placeholder="+216 98 000 000"
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-xs font-bold block">الولاية *</label>
                  <select
                    value={manualGov}
                    onChange={e => {
                      const nextGov = e.target.value;
                      setManualGov(nextGov);
                      setManualCity(getDelegationsForGovernorate(nextGov)[0] || '');
                    }}
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                  >
                    {TUNISIAN_GOVERNORATES.map(g => (
                      <option key={g.id} value={g.id} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">{g.nameAr}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold block">المعتمدية *</label>
                  <select
                    value={manualCity}
                    onChange={e => setManualCity(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00]"
                  >
                    {getDelegationsForGovernorate(manualGov).map(del => (
                      <option key={del} value={del} className="bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3]">{del}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">المبلغ الإجمالي (د.ت) *</label>
                <input
                  type="number"
                  step="0.001"
                  required
                  value={manualAmount}
                  onChange={e => setManualAmount(e.target.value)}
                  placeholder="120.000"
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono outline-none focus:border-[#FF6B00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold block">ملاحظات الطلبية</label>
                <input
                  type="text"
                  value={manualNotes}
                  onChange={e => setManualNotes(e.target.value)}
                  placeholder="طلب عبر اتصال واتساب..."
                  className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
                />
              </div>

              {entityModalError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{entityModalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={entitySaving}
                  onClick={() => { setEntityModalError(''); setShowAddManualOrderModal(false); }}
                  className="px-3 py-2 text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={entitySaving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60 active:scale-95"
                >
                  {entitySaving ? 'جارٍ التسجيل...' : 'تسجيل واحتساب الطلب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Double Confirmation Hard Delete Dialog (Steps 1 & 2) */}
      {deleteConfirmModal.isOpen && (
        <div
          onClick={() => {
            if (!deleteBusy) {
              setDeleteError('');
              setDeleteConfirmModal({ isOpen: false, step: 1, type: 'product', id: '', title: '' });
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-md bg-white dark:bg-[#141418] rounded-3xl p-5 shadow-2xl space-y-4 border ${
              deleteConfirmModal.step === 2 ? 'border-red-600/60' : 'border-amber-500/40'
            }`}
          >
            {deleteConfirmModal.step === 1 ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <h3 className="text-sm font-black">تأكيد الحذف (الخطوة 1 من 2)</h3>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600">
                    طلب مراجعة
                  </span>
                </div>

                <p className="text-xs text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
                  هل تريد بالفعل حذف <strong className="text-red-600 dark:text-red-400">{deleteConfirmModal.title}</strong>؟
                  عند المتابعة ستنتقل إلى رسالة التأكيد النهائية قبل تنفيذ أي حذف على الخادم.
                </p>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2D8] dark:border-[#23232A]">
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteConfirmModal({ isOpen: false, step: 1, type: 'product', id: '', title: '' });
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:bg-[#EBE7DF] dark:hover:bg-[#1C1C22] cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteConfirmModal(prev => ({ ...prev, step: 2 }));
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs cursor-pointer active:scale-95"
                  >
                    متابعة للحذف النهائي
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-red-600">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <h3 className="text-sm font-black">تحذير نهائي: غير قابل للاسترجاع (2 من 2)</h3>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600">
                    حذف دائم
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 space-y-1.5 leading-relaxed">
                  <p>
                    أنت على وشك حذف <strong>{deleteConfirmModal.title}</strong> حذفاً نهائياً وحقيقياً.
                  </p>
                  <p className="font-bold">
                    هذا الإجراء نهائي وغير قابل للاسترجاع من النظام أو من واجهة المتجر:
                  </p>
                  <ul className="list-disc list-inside text-[11px] space-y-0.5">
                    <li>إزالة السجل نهائياً من قاعدة البيانات الدائمة وتنظيف الروابط المرتبطة به.</li>
                    {(deleteConfirmModal.type === 'product' || deleteConfirmModal.type === 'partner') && (
                      <li>حذف ملفات الصور المرفوعة الخاصة به من التخزين السحابي (Cloudflare R2) ما لم تكن مشتركة مع عنصر أو طلب آخر.</li>
                    )}
                    <li>الطلبات المالية المدفوعة والنسخ الاحتياطية المُنشأة مسبقاً تبقى محفوظة وفق سياسة الاحتفاظ القانونية.</li>
                  </ul>
                </div>

                {deleteError && (
                  <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/40 text-xs font-bold text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{deleteError}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E2D8] dark:border-[#23232A]">
                  <button
                    type="button"
                    disabled={deleteBusy}
                    onClick={() => {
                      setDeleteError('');
                      setDeleteConfirmModal(prev => ({ ...prev, step: 1 }));
                    }}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8] hover:bg-[#EBE7DF] dark:hover:bg-[#1C1C22] disabled:opacity-50 cursor-pointer"
                  >
                    رجوع
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleteBusy}
                      onClick={() => {
                        setDeleteError('');
                        setDeleteConfirmModal({ isOpen: false, step: 1, type: 'product', id: '', title: '' });
                      }}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:bg-[#EBE7DF] dark:hover:bg-[#1C1C22] disabled:opacity-50 cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={deleteBusy}
                      onClick={() => void executeDelete()}
                      className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-60 active:scale-95"
                    >
                      {deleteBusy ? 'جارٍ الحذف والتحقق من الخادم...' : 'نعم، تنفيذ الحذف النهائي الآن'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
};

export default OwnerDashboard;
