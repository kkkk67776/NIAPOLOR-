import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  Lock,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  LayoutDashboard,
  Fingerprint,
  Mail,
  KeyRound,
  Loader2,
  Check,
  X,
  ExternalLink,
} from 'lucide-react';
import emailjs from '@emailjs/browser';
import {
  setOwnerUnlocked,
  setOwnerGoogleUser,
  clearOwnerSecuritySession,
  checkServerSession,
  getAuthorizedOwnerEmail,
  getAdminAuthHeaders,
  verifyAccessCodeServer,
  verifyWebAuthnAutoLoginServer,
  verifyPinServer,
  updatePinServer,
  clearPendingVaultGateToken,
  hasPendingVaultGateToken,
  obtainMasterKeyStepUpProof,
  createCrossDeviceMasterKeyChallenge,
  pollMasterKeyApprovalStatus,
  completeMasterKeyApprovalLogin,
  authenticateMasterKeyPhoneQueue,
  decideMasterKeyApprovalServer,
  fetchPublicRecoveryStatus,
  initiateEmergencyRecoveryServer,
  executeEmergencyRecoveryServer,
  requestManualRecoveryReviewServer,
  registerMasterKeyFlow,
  type PendingMasterKeyApprovalSummary,
} from '../../lib/security';

const EMAILJS_SERVICE_ID = import.meta.env.VITE_EMAILJS_SERVICE_ID || 'YOUR_SERVICE_ID';
const EMAILJS_TEMPLATE_ID = import.meta.env.VITE_EMAILJS_TEMPLATE_ID || 'YOUR_TEMPLATE_ID';
const EMAILJS_PUBLIC_KEY = import.meta.env.VITE_EMAILJS_PUBLIC_KEY || 'YOUR_PUBLIC_KEY';

const SESSION_DURATION = 15 * 60 * 1000;

type VaultModalView =
  | 'access_code'
  | 'webauthn'
  | 'pin'
  | 'change_pin'
  | 'awaiting_approval'
  | 'phone_queue'
  | 'recovery';

interface OwnerSecurityRoomProps {
  onUnlockSuccess?: () => void;
  onNavigate?: (route: string, state?: any) => void;
  vaultOpenNonce?: number;
  hideFloatingBar?: boolean;
}

export default function OwnerSecurityRoom({ onUnlockSuccess, onNavigate, vaultOpenNonce = 0, hideFloatingBar = false }: OwnerSecurityRoomProps) {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalView, setModalView] = useState<VaultModalView>('access_code');

  const [accessCodeInput, setAccessCodeInput] = useState('');
  const [pin, setPin] = useState<string[]>(['', '', '', '', '', '']);
  const [confirmPin, setConfirmPin] = useState<string[]>(['', '', '', '', '', '']);
  const [oldPin, setOldPin] = useState<string[]>(['', '', '', '', '', '']);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);

  const [attempts, setAttempts] = useState(0);
  const [lockoutTime, setLockoutTime] = useState(0);
  const wasUnlockedRef = useRef(false);

  // Pending login Master Key approval state
  const [pendingApproval, setPendingApproval] = useState<{
    approvalId: string;
    pollSecret: string;
    challenge: string;
    expiresAt: string;
    emailMasked?: string;
    hasActiveMasterKey?: boolean;
    canUseEmailFallback?: boolean;
  } | null>(null);
  const [trustDeviceLabel, setTrustDeviceLabel] = useState('');
  const approvalPollRef = useRef<number | null>(null);
  const autoWebAuthnInFlightRef = useRef(false);
  const webauthnAttemptedRef = useRef(false);
  const [webauthnAttempted, setWebauthnAttempted] = useState(false);
  const [webauthnCanRetry, setWebauthnCanRetry] = useState(false);
  const [webauthnFallbackReason, setWebauthnFallbackReason] = useState('');

  // PIN Change Master Key Step-Up state
  const [pinChangeRemoteChallenge, setPinChangeRemoteChallenge] = useState<{
    approvalId: string;
    pollSecret: string;
    oldPin: string;
    newPin: string;
  } | null>(null);

  // Phone Queue Approval Mode (Samsung Galaxy A05)
  const [phoneAuthToken, setPhoneAuthToken] = useState('');
  const [phoneQueueItems, setPhoneQueueItems] = useState<PendingMasterKeyApprovalSummary[]>([]);

  // Independent Emergency Owner Recovery state
  const [recoveryInfo, setRecoveryInfo] = useState<{
    ownerEmailMasked?: string;
    emailDeliveryConfigured?: boolean;
    hasActiveMasterKey?: boolean;
    hasSecondaryRecovery?: boolean;
  } | null>(null);
  const [recoveryChallengeId, setRecoveryChallengeId] = useState('');
  const [recoveryEmailOtp, setRecoveryEmailOtp] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [recoveryPassphraseInput, setRecoveryPassphraseInput] = useState('');
  const [recoveryNewPin, setRecoveryNewPin] = useState('');
  const [recoveryNewAccessCode, setRecoveryNewAccessCode] = useState('');
  const [recoveryOnboardingToken, setRecoveryOnboardingToken] = useState('');
  const [manualReviewReason, setManualReviewReason] = useState('');
  const [manualReviewContactNote, setManualReviewContactNote] = useState('');
  const [manualReviewSubmittedId, setManualReviewSubmittedId] = useState('');

  const stopPolling = () => {
    if (approvalPollRef.current) {
      window.clearInterval(approvalPollRef.current);
      approvalPollRef.current = null;
    }
  };

  const formatWebAuthnFallbackNotice = (reason?: string, explicitError?: string): string => {
    switch (reason) {
      case 'NO_ACTIVE_PRIMARY_DEVICE':
        return 'لا يوجد جهاز رئيسي نشط بـ Passkey مسجل بعد. تم التحويل إلى رمز الـ PIN البديل مع تسجيل الحدث.';
      case 'WEBAUTHN_UNSUPPORTED':
      case 'WEBAUTHN_NOT_SUPPORTED':
        return 'المتصفح أو الجهاز الحالي لا يدعم مصادقة Passkey التلقائية. تم التحويل إلى رمز الـ PIN البديل.';
      case 'PLATFORM_AUTHENTICATOR_UNAVAILABLE':
        return 'مُصادق الجهاز المحلي غير متاح حالياً للتحقق التلقائي. تم التحويل إلى رمز الـ PIN البديل.';
      case 'WEBAUTHN_CANCELLED_OR_TIMEOUT':
        return 'تم إلغاء مطالبة Passkey أو انتهت مهلته. يمكنك إعادة المحاولة أو الدخول عبر رمز الـ PIN البديل.';
      default:
        return explicitError || 'تعذر إكمال التحقق التلقائي عبر Passkey. تم التحويل إلى رمز الـ PIN البديل.';
    }
  };

  const openModal = (view: VaultModalView = 'access_code', initialError = '') => {
    stopPolling();
    setIsModalOpen(true);
    setModalView(view);
    setError(initialError);
    setSuccessMsg('');
    setAccessCodeInput('');
    setPin(['', '', '', '', '', '']);
    setConfirmPin(['', '', '', '', '', '']);
    setOldPin(['', '', '', '', '', '']);
    setPinChangeRemoteChallenge(null);

    if (view === 'access_code') {
      webauthnAttemptedRef.current = false;
      setWebauthnAttempted(false);
      setWebauthnCanRetry(false);
      setWebauthnFallbackReason('');
    }

    if (view === 'recovery') {
      void fetchPublicRecoveryStatus().then((st) => {
        if (st.success) setRecoveryInfo(st);
      });
    }

    if (view === 'access_code') {
      setTimeout(() => {
        document.getElementById('vault-access-code-input')?.focus();
      }, 150);
    } else if (view === 'pin' || view === 'change_pin') {
      setTimeout(() => {
        const firstInputId = view === 'change_pin' ? 'old-pin-0' : 'pin-0';
        document.getElementById(firstInputId)?.focus();
      }, 150);
    }
  };

  const openVaultWithAutoWebAuthn = async (fallbackInitialError = '') => {
    if (!hasPendingVaultGateToken()) {
      openModal('access_code', fallbackInitialError);
      return;
    }
    if (autoWebAuthnInFlightRef.current) return;
    autoWebAuthnInFlightRef.current = true;
    stopPolling();
    setIsModalOpen(true);
    setModalView('webauthn');
    setError('');
    setSuccessMsg('');
    setLoading(true);
    webauthnAttemptedRef.current = false;
    setWebauthnAttempted(false);
    setWebauthnCanRetry(false);

    let gateExpired = false;
    let fallbackReason = 'WEBAUTHN_FALLBACK';
    let fallbackError: string | undefined;
    let canRetry = false;

    try {
      const autoRes = await verifyWebAuthnAutoLoginServer();
      if (autoRes.success) {
        webauthnAttemptedRef.current = true;
        setWebauthnAttempted(true);
        setWebauthnFallbackReason('');
        setWebauthnCanRetry(false);
        setLoading(false);
        sendEmailAlert('دخول فوري عبر WebAuthn', 'تم فتح مركز التحكم تلقائياً بالبصمة دون طلب PIN.');
        unlockVault();
        return;
      }
      gateExpired = Boolean(autoRes.gateExpired);
      fallbackReason = autoRes.fallbackReason || 'WEBAUTHN_FALLBACK';
      fallbackError = autoRes.error;
      canRetry = Boolean(autoRes.canRetry);
    } catch {
      fallbackReason = 'WEBAUTHN_EXCEPTION';
      canRetry = true;
    } finally {
      autoWebAuthnInFlightRef.current = false;
      setLoading(false);
    }

    if (gateExpired) {
      clearPendingVaultGateToken();
      openModal(
        'access_code',
        fallbackError || 'انتهت صلاحية شيفرة الوصول السرية. يرجى إدخالها مجدداً للمتابعة.'
      );
      return;
    }

    webauthnAttemptedRef.current = true;
    setWebauthnAttempted(true);
    setWebauthnFallbackReason(fallbackReason);
    setWebauthnCanRetry(canRetry);
    openModal('pin', fallbackInitialError || formatWebAuthnFallbackNotice(fallbackReason, fallbackError));
  };

  useEffect(() => {
    let active = true;
    const syncInitialSession = async () => {
      const encryptedSession = sessionStorage.getItem('echox_owner_session');
      if (encryptedSession) {
        let localValid = false;
        try {
          const parsed = JSON.parse(atob(encryptedSession));
          localValid = Boolean(parsed.unlocked && parsed.exp > Date.now());
        } catch {
          localValid = false;
        }
        if (localValid) {
          const serverAlive = await checkServerSession();
          if (!active) return;
          if (serverAlive) {
            wasUnlockedRef.current = true;
            setIsUnlocked(true);
            setOwnerUnlocked(true);
            setOwnerGoogleUser({
              email: getAuthorizedOwnerEmail() || 'owner@echox.local',
              uid: 'echox_owner_session',
            });
          } else {
            wasUnlockedRef.current = false;
            clearOwnerSecuritySession();
            setIsUnlocked(false);
          }
        } else {
          wasUnlockedRef.current = false;
          clearOwnerSecuritySession();
        }
      } else {
        const serverAlive = await checkServerSession();
        if (!active) return;
        if (serverAlive) {
          wasUnlockedRef.current = true;
          setIsUnlocked(true);
          setOwnerUnlocked(true);
          setOwnerGoogleUser({
            email: getAuthorizedOwnerEmail() || 'owner@echox.local',
            uid: 'echox_owner_session',
          });
        }
      }

      if (active && hasPendingVaultGateToken()) {
        void openVaultWithAutoWebAuthn();
      }
    };

    void syncInitialSession();
    return () => {
      active = false;
      stopPolling();
    };
  }, []);

  useEffect(() => {
    if (vaultOpenNonce > 0) {
      if (isUnlocked) {
        if (onUnlockSuccess) onUnlockSuccess();
      } else if (hasPendingVaultGateToken()) {
        void openVaultWithAutoWebAuthn();
      } else {
        openModal('access_code');
      }
    }
  }, [vaultOpenNonce, isUnlocked]);

  useEffect(() => {
    if (!isModalOpen) return;
    if (modalView === 'pin') {
      if (!hasPendingVaultGateToken()) {
        openModal('access_code');
      } else if (!webauthnAttemptedRef.current && !autoWebAuthnInFlightRef.current) {
        void openVaultWithAutoWebAuthn();
      }
    }
  }, [isModalOpen, modalView]);

  useEffect(() => {
    const handleOpenVaultEvent = () => {
      if (isUnlocked) {
        if (onUnlockSuccess) onUnlockSuccess();
      } else if (hasPendingVaultGateToken()) {
        void openVaultWithAutoWebAuthn();
      } else {
        openModal('access_code');
      }
    };
    const handleOpenRecoveryEvent = () => {
      openModal('recovery');
    };
    const handleOpenPhoneQueueEvent = () => {
      openModal('phone_queue');
    };
    const handleSessionExpired = () => {
      const hadActiveSession = wasUnlockedRef.current;
      wasUnlockedRef.current = false;
      setIsUnlocked(false);
      if (hadActiveSession) {
        clearOwnerSecuritySession();
        openModal(
          'access_code',
          'انتهت جلسة الخادم (أو أُعيد تشغيل الخادم). يرجى إدخال شيفرة الوصول السرية ثم تأكيد Passkey لمتابعة التعديل.'
        );
      }
    };
    window.addEventListener('open_echox_vault', handleOpenVaultEvent);
    window.addEventListener('open_echox_recovery', handleOpenRecoveryEvent);
    window.addEventListener('open_echox_phone_approve', handleOpenPhoneQueueEvent);
    window.addEventListener('echox_session_expired', handleSessionExpired);
    return () => {
      window.removeEventListener('open_echox_vault', handleOpenVaultEvent);
      window.removeEventListener('open_echox_recovery', handleOpenRecoveryEvent);
      window.removeEventListener('open_echox_phone_approve', handleOpenPhoneQueueEvent);
      window.removeEventListener('echox_session_expired', handleSessionExpired);
    };
  }, [isUnlocked, onUnlockSuccess]);

  useEffect(() => {
    if (lockoutTime <= 0) return;
    const timer = setInterval(() => {
      setLockoutTime((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutTime]);

  const sendEmailAlert = (type: string, details: string = '') => {
    if (
      !EMAILJS_SERVICE_ID ||
      EMAILJS_SERVICE_ID === 'YOUR_SERVICE_ID' ||
      !EMAILJS_PUBLIC_KEY ||
      EMAILJS_PUBLIC_KEY === 'YOUR_PUBLIC_KEY'
    ) {
      return;
    }

    emailjs
      .send(
        EMAILJS_SERVICE_ID,
        EMAILJS_TEMPLATE_ID,
        {
          alert_type: type,
          time: new Date().toLocaleString('ar-TN'),
          details,
        },
        EMAILJS_PUBLIC_KEY
      )
      .catch((err) => console.warn('EmailJS notice:', err));
  };

  const handlePinChange = (index: number, value: string, targetType: 'pin' | 'confirm' | 'old') => {
    if (isNaN(Number(value))) return;
    const cleaned = value.replace(/\D/g, '').slice(-1);

    if (targetType === 'old') {
      setOldPin((prev) => {
        const arr = [...prev];
        arr[index] = cleaned;
        return arr;
      });
      if (cleaned && index < 5) document.getElementById(`old-pin-${index + 1}`)?.focus();
    } else if (targetType === 'confirm') {
      setConfirmPin((prev) => {
        const arr = [...prev];
        arr[index] = cleaned;
        return arr;
      });
      if (cleaned && index < 5) document.getElementById(`pin-conf-${index + 1}`)?.focus();
    } else {
      setPin((prev) => {
        const arr = [...prev];
        arr[index] = cleaned;
        return arr;
      });
      if (cleaned && index < 5) document.getElementById(`pin-${index + 1}`)?.focus();
    }
  };

  const handleKeyDownInput = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>,
    targetType: 'pin' | 'confirm' | 'old'
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleConfirmSubmit();
      return;
    }
    if (e.key === 'Backspace') {
      const currentVal =
        targetType === 'old' ? oldPin[index] : targetType === 'confirm' ? confirmPin[index] : pin[index];
      if (!currentVal && index > 0) {
        const prefix = targetType === 'old' ? 'old-pin-' : targetType === 'confirm' ? 'pin-conf-' : 'pin-';
        document.getElementById(`${prefix}${index - 1}`)?.focus();
      }
    }
  };

  const startApprovalPolling = (approvalId: string, pollSecret: string) => {
    stopPolling();
    approvalPollRef.current = window.setInterval(async () => {
      const st = await pollMasterKeyApprovalStatus(approvalId, pollSecret);
      if (!st.success) return;
      if (st.status === 'approved') {
        stopPolling();
        const completed = await completeMasterKeyApprovalLogin({
          approvalId,
          pollSecret,
          trustDeviceName: trustDeviceLabel.trim() || undefined,
        });
        if (completed.success) {
          setPendingApproval(null);
          sendEmailAlert('دخول موثق بموافقة Master Key', 'تمت موافقة الهاتف الرئيسي على الجهاز الجديد.');
          unlockVault();
        } else {
          setError(completed.error || 'تعذر إكمال الدخول بعد الموافقة.');
        }
      } else if (st.status === 'rejected') {
        stopPolling();
        setPendingApproval(null);
        setError('تم رفض طلب الدخول من هاتف المالك الرئيسي (Samsung Galaxy A05).');
      } else if (st.status === 'expired') {
        stopPolling();
        setPendingApproval(null);
        setError('انتهت مهلة موافقة المفتاح الرئيسي. أعد المحاولة من جديد.');
      }
    }, 2000);
  };

  const handleConfirmSubmit = async () => {
    if (lockoutTime > 0 || loading) return;
    const enteredPin = pin.join('');

    if (modalView === 'change_pin') {
      const enteredOldPin = oldPin.join('');
      const confirmedPinStr = confirmPin.join('');

      if (enteredOldPin.length < 6 || enteredPin.length < 6 || confirmedPinStr.length < 6) {
        setError('يرجى ملء جميع الحقول بالأرقام كاملة (6 أرقام)');
        triggerShake();
        return;
      }

      if (enteredPin !== confirmedPinStr) {
        setError('الرمز الجديد وتأكيده غير متطابقين');
        triggerShake();
        return;
      }

      setLoading(true);
      setError('');
      let updateResult = await updatePinServer(enteredOldPin, enteredPin);

      if (!updateResult.success && updateResult.requiresMasterKeyAuth) {
        // Attempt direct Master Key biometric step-up first if on Samsung Galaxy A05
        const stepUp = await obtainMasterKeyStepUpProof('update_pin');
        if (stepUp.success && stepUp.masterKeyProof) {
          updateResult = await updatePinServer(enteredOldPin, enteredPin, {
            masterKeyProof: stepUp.masterKeyProof,
          });
        } else {
          // Otherwise open remote approval request for Master Key phone
          const ch = await createCrossDeviceMasterKeyChallenge('update_pin');
          setLoading(false);
          if (!ch.success || !ch.approvalId || !ch.pollSecret) {
            setError(ch.error || updateResult.error || 'يتطلب تغيير PIN موافقة المفتاح الرئيسي.');
            return;
          }
          setPinChangeRemoteChallenge({
            approvalId: ch.approvalId,
            pollSecret: ch.pollSecret,
            oldPin: enteredOldPin,
            newPin: enteredPin,
          });
          setSuccessMsg('بانتظار موافقة هاتف Samsung Galaxy A05 على تغيير رمز PIN...');
          stopPolling();
          approvalPollRef.current = window.setInterval(async () => {
            const st = await pollMasterKeyApprovalStatus(ch.approvalId!, ch.pollSecret!);
            if (st.success && st.status === 'approved') {
              stopPolling();
              const comp = await completeMasterKeyApprovalLogin({
                approvalId: ch.approvalId!,
                pollSecret: ch.pollSecret!,
              });
              if (comp.success && comp.masterKeyProof) {
                const retryRes = await updatePinServer(enteredOldPin, enteredPin, {
                  masterKeyProof: comp.masterKeyProof,
                });
                if (retryRes.success) {
                  setPinChangeRemoteChallenge(null);
                  setSuccessMsg(retryRes.message || 'تم تغيير رمز الحماية بنجاح بعد موافقة المفتاح الرئيسي ✓');
                  setTimeout(() => {
                    setModalView('access_code');
                    setIsModalOpen(false);
                  }, 1100);
                } else {
                  setError(retryRes.error || 'فشل حفظ الـ PIN الجديد.');
                }
              }
            } else if (st.status === 'rejected' || st.status === 'expired') {
              stopPolling();
              setPinChangeRemoteChallenge(null);
              setError('تم رفض أو انتهاء مهلة موافقة المفتاح الرئيسي.');
            }
          }, 2000);
          return;
        }
      }

      setLoading(false);

      if (!updateResult.success) {
        setError(updateResult.error || 'تعذر تحديث رمز الـ PIN على الخادم');
        triggerShake();
        return;
      }

      setSuccessMsg(updateResult.message || 'تم تغيير رمز الحماية بنجاح على الخادم عبر Argon2id!');
      sendEmailAlert('تغيير رمز الحماية', 'تم تغيير رمز PIN لمركز التحكم بنجاح.');

      setTimeout(() => {
        setModalView('access_code');
        setIsModalOpen(false);
      }, 1000);
      return;
    }

    if (enteredPin.length < 6) {
      setError('يرجى إدخال رمز PIN كاملاً (6 أرقام)');
      triggerShake();
      return;
    }

    setLoading(true);
    setError('');
    const serverResult = await verifyPinServer(enteredPin, {
      webauthnFallbackUsed: true,
      webauthnFallbackReason: webauthnFallbackReason || 'WEBAUTHN_FALLBACK',
    });

    if (serverResult.requiresMasterKeyApproval && serverResult.approvalId && serverResult.pollSecret && serverResult.challenge) {
      setAttempts(0);
      setLoading(false);
      setPendingApproval({
        approvalId: serverResult.approvalId,
        pollSecret: serverResult.pollSecret,
        challenge: serverResult.challenge,
        expiresAt: serverResult.expiresAt || '',
        emailMasked: serverResult.emailMasked,
        hasActiveMasterKey: serverResult.hasActiveMasterKey,
        canUseEmailFallback: serverResult.canUseEmailFallback,
      });
      setModalView('awaiting_approval');
      startApprovalPolling(serverResult.approvalId, serverResult.pollSecret);
      return;
    }

    if (serverResult.success) {
      setAttempts(0);
      sendEmailAlert('دخول ناجح', 'تم فتح مركز التحكم بنجاح.');
      unlockVault();
    } else {
      const newAttempts = attempts + 1;
      setAttempts(newAttempts);
      triggerShake();
      setPin(['', '', '', '', '', '']);
      document.getElementById('pin-0')?.focus();

      if (serverResult.lockedOut) {
        setLockoutTime(serverResult.remainingSeconds || 30);
        sendEmailAlert('تنبيه أمني خطير', `محاولات فاشلة متكررة (${newAttempts} محاولات).`);
        setError(serverResult.error || 'تم تجاوز الحد المسموح. تم تجميد البوابة لمدة 30 ثانية.');
      } else if (serverResult.httpStatus === 403 && !serverResult.attemptsLeft && /الشيفرة|انتهت صلاحية|البوابة السرية/.test(serverResult.error || '')) {
        clearPendingVaultGateToken();
        openModal(
          'access_code',
          serverResult.error || 'انتهت صلاحية شيفرة الوصول السرية، يرجى إدخالها مجدداً للمتابعة.'
        );
      } else {
        setError(
          serverResult.error ||
            `الرمز غير صحيح! المحاولات المتبقية: ${serverResult.attemptsLeft ?? Math.max(0, 5 - newAttempts)}`
        );
      }
    }
    setLoading(false);
  };

  const handleAccessCodeSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (lockoutTime > 0 || loading) return;
    const trimmed = accessCodeInput.trim();
    if (trimmed.length < 3) {
      setError('يرجى إدخال شيفرة الوصول السرية كاملة.');
      triggerShake();
      return;
    }

    setLoading(true);
    setError('');
    setSuccessMsg('');
    const res = await verifyAccessCodeServer(trimmed);
    setAccessCodeInput('');
    setLoading(false);

    if (!res.success || !res.gateToken) {
      triggerShake();
      if (res.lockedOut) {
        setLockoutTime(res.remainingSeconds || 30);
        setError(res.error || 'تم تجميد بوابة شيفرة الوصول مؤقتاً. يرجى الانتظار.');
      } else {
        setError(res.error || 'شيفرة الوصول السرية غير صحيحة.');
      }
      setTimeout(() => {
        document.getElementById('vault-access-code-input')?.focus();
      }, 60);
      return;
    }

    await openVaultWithAutoWebAuthn();
  };

  const handleDirectSignWithThisPhone = async () => {
    if (!pendingApproval) return;
    setLoading(true);
    setError('');
    const dec = await decideMasterKeyApprovalServer({
      approval: {
        approvalId: pendingApproval.approvalId,
        kind: 'device_login',
        challenge: pendingApproval.challenge,
        requestDevice: { defaultName: 'Current Phone', deviceType: 'mobile', browser: '', userAgentSummary: '', ip: '' },
        status: 'pending',
        trustDeviceRequested: true,
        createdAt: new Date().toISOString(),
        expiresAt: pendingApproval.expiresAt,
      },
      decision: 'approve',
      trustDevice: true,
    });
    if (!dec.success) {
      setLoading(false);
      setError(dec.error || 'تعذر توقيع الموافقة من هذا الجهاز.');
      return;
    }
    stopPolling();
    const completed = await completeMasterKeyApprovalLogin({
      approvalId: pendingApproval.approvalId,
      pollSecret: pendingApproval.pollSecret,
      trustDeviceName: trustDeviceLabel.trim() || 'Samsung Galaxy A05 (Master Key)',
    });
    setLoading(false);
    if (!completed.success) {
      setError(completed.error || 'تعذر إكمال الدخول.');
      return;
    }
    setPendingApproval(null);
    unlockVault();
  };

  const handleSubmitManualRecoveryReview = async () => {
    if (manualReviewReason.trim().length < 5) {
      setError('يرجى توضيح سبب طلب المراجعة اليدوية (5 محارف على الأقل).');
      return;
    }
    setLoading(true);
    setError('');
    const res = await requestManualRecoveryReviewServer(
      manualReviewReason.trim(),
      manualReviewContactNote.trim() || undefined
    );
    setLoading(false);
    if (!res.success || !res.request) {
      setError(res.error || 'تعذر تسجيل طلب المراجعة اليدوية.');
      return;
    }
    setManualReviewSubmittedId(res.request.requestId);
    setSuccessMsg(
      res.message || 'تم تسجيل طلب المراجعة اليدوية (Pending Manual Review) ولن يتم فتح الحساب تلقائياً.'
    );
  };

  const handleOpenPhoneQueue = async () => {
    setLoading(true);
    setError('');
    setSuccessMsg('');
    const authRes = await authenticateMasterKeyPhoneQueue();
    setLoading(false);
    if (!authRes.success || !authRes.phoneAuthToken) {
      setError(authRes.error || 'تعذر التحقق من هوية المفتاح الرئيسي على هذا الهاتف.');
      return;
    }
    setPhoneAuthToken(authRes.phoneAuthToken);
    setPhoneQueueItems(authRes.pendingApprovals || []);
    setSuccessMsg('تم التحقق من هوية هاتف Samsung Galaxy A05 بنجاح ✓');
  };

  const handlePhoneQueueDecision = async (
    item: PendingMasterKeyApprovalSummary,
    decision: 'approve' | 'reject',
    trustDevice: boolean
  ) => {
    setLoading(true);
    setError('');
    const res = await decideMasterKeyApprovalServer({
      approval: item,
      decision,
      trustDevice,
      phoneAuthToken,
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || 'تعذر تنفيذ قرار المفتاح الرئيسي.');
      return;
    }
    setPhoneQueueItems((prev) => prev.filter((x) => x.approvalId !== item.approvalId));
    setSuccessMsg(res.message || 'تم تنفيذ القرار بنجاح ✓');
  };

  const handleInitiateEmergencyRecovery = async () => {
    setLoading(true);
    setError('');
    const res = await initiateEmergencyRecoveryServer();
    setLoading(false);
    if (!res.success) {
      setError(res.error || 'تعذر بدء استعادة الطوارئ.');
      return;
    }
    setRecoveryChallengeId(res.challengeId || '');
    setSuccessMsg(
      ((res.delivery as any)?.sent || res.delivery?.delivered)
        ? `تم إرسال رمز طوارئ إلى ${res.emailMasked}.`
        : 'تم فتح جلسة الاستعادة الطارئة — أدخل رمز الاستعادة أو عبارة المالك المستقلة.'
    );
  };

  const handleExecuteEmergencyRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = await executeEmergencyRecoveryServer({
      challengeId: recoveryChallengeId || undefined,
      emailOtp: recoveryEmailOtp.trim() || undefined,
      recoveryCode: recoveryCodeInput.trim() || undefined,
      ownerPassphrase: recoveryPassphraseInput.trim() || undefined,
      newPin: recoveryNewPin.trim(),
      newAccessCode: recoveryNewAccessCode.trim(),
      revokeAllTrustedDevices: true,
      revokeLostMasterKeys: true,
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || 'فشل التحقق من عوامل استعادة المالك.');
      triggerShake();
      return;
    }
    setRecoveryOnboardingToken(res.recoveryOnboardingToken || '');
    setSuccessMsg(res.message || 'تمت استعادة ملكية المنصة وإبطال جميع الجلسات والمفاتيح السابقة بنجاح ✓');
  };

  const handleRegisterReplacementMasterKeyAfterRecovery = async () => {
    if (!recoveryOnboardingToken) return;
    setLoading(true);
    setError('');
    const res = await registerMasterKeyFlow({
      label: 'NIAPOLOR Replacement Master Key',
      deviceModelLabel: 'Samsung Galaxy A05 (Replacement)',
      osLabel: 'Android 15',
      isReplacement: true,
      recoveryOnboardingToken,
    });
    setLoading(false);
    if (!res.success) {
      setError(res.error || 'تعذر تسجيل المفتاح الرئيسي البديل.');
      return;
    }
    setRecoveryOnboardingToken('');
    setSuccessMsg('تم تسجيل المفتاح الرئيسي البديل بنجاح! يمكنك الآن الدخول بالشيفرة ورمز الـ PIN الجديدين.');
  };

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  const unlockVault = () => {
    stopPolling();
    wasUnlockedRef.current = true;
    setIsUnlocked(true);
    setIsModalOpen(false);
    setModalView('access_code');
    setAccessCodeInput('');
    webauthnAttemptedRef.current = false;
    setWebauthnAttempted(false);
    setWebauthnCanRetry(false);
    setWebauthnFallbackReason('');

    const sessionPayload = {
      unlocked: true,
      exp: Date.now() + SESSION_DURATION,
    };
    sessionStorage.setItem('echox_owner_session', btoa(JSON.stringify(sessionPayload)));

    setOwnerUnlocked(true);
    setOwnerGoogleUser({
      email: getAuthorizedOwnerEmail() || 'owner@echox.local',
      uid: 'echox_owner_session',
    });

    window.dispatchEvent(new CustomEvent('echox_session_refreshed'));
    if (onUnlockSuccess) onUnlockSuccess();
  };

  const lockAndHide = () => {
    const authHeaders = getAdminAuthHeaders();
    fetch('/api/owner/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders,
    }).catch(() => {});
    wasUnlockedRef.current = false;
    setIsUnlocked(false);
    setIsModalOpen(false);
    clearOwnerSecuritySession();
    setOwnerUnlocked(false);
    if (window.location.pathname.startsWith('/owner')) {
      if (onNavigate) {
        onNavigate('/');
      } else {
        window.location.href = '/';
      }
    }
  };

  const handleGoToDashboard = () => {
    if (onNavigate) {
      onNavigate('/owner/dashboard');
    } else {
      window.location.href = '/owner/dashboard';
    }
  };

  if (isUnlocked && !isModalOpen) {
    if (hideFloatingBar) return null;
    return (
      <aside
        aria-label="شريط أمان مركز التحكم"
        className="fixed bottom-20 sm:bottom-6 start-3 sm:start-6 z-30 bg-[#0A0A0F]/95 border border-[#F59E0B]/40 backdrop-blur-md px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl shadow-2xl flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-gray-300 animate-fadeIn max-w-[calc(100vw-1.5rem)]"
      >
        <span className="flex h-2.5 w-2.5 relative">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
        </span>
        <span className="font-bold text-white">مركز التحكم نشط ومؤمن (Argon2id)</span>

        <button
          type="button"
          onClick={handleGoToDashboard}
          className="bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 text-[#F59E0B] px-3 py-1.5 rounded-xl transition border border-[#F59E0B]/40 flex items-center gap-1.5 font-bold cursor-pointer"
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
          <span>مركز التحكم</span>
        </button>

        <a
          href="https://niapolor-qait.vercel.app/owner/dashboard"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="لوحة الإدارة (Owner Dashboard)"
          title="Owner Dashboard"
          className="bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 text-[#F59E0B] px-3 py-1.5 rounded-xl transition border border-[#F59E0B]/35 flex items-center gap-1.5 font-bold whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          <span>لوحة الإدارة</span>
        </a>

        <button
          type="button"
          onClick={() => openModal('change_pin')}
          className="bg-white/5 hover:bg-white/10 text-gray-300 px-2.5 py-1.5 rounded-xl transition border border-white/10 flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3 text-[#F59E0B]" />
          <span>تغيير الرمز</span>
        </button>

        <button
          type="button"
          onClick={lockAndHide}
          className="bg-red-500/20 hover:bg-red-500/30 text-red-400 px-2.5 py-1.5 rounded-xl transition border border-red-500/30 flex items-center gap-1 cursor-pointer"
        >
          <Lock className="w-3 h-3" />
          <span>قفل وإخفاء</span>
        </button>
      </aside>
    );
  }

  if (!isModalOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-xl p-4 animate-fadeIn overflow-y-auto">
      <div
        className={`relative w-full max-w-md bg-[#0A0A0F] border border-[#F59E0B]/30 rounded-2xl p-6 sm:p-8 shadow-2xl text-white my-auto ${
          shake ? 'animate-shake' : ''
        }`}
      >
        <div className="flex flex-col items-center mb-5 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center justify-center text-[#F59E0B] mb-3 shadow-inner">
            {modalView === 'webauthn' || modalView === 'phone_queue' || modalView === 'awaiting_approval' ? (
              <Fingerprint className={`w-6 h-6 ${modalView === 'webauthn' ? 'animate-pulse' : ''}`} />
            ) : modalView === 'recovery' ? (
              <KeyRound className="w-6 h-6" />
            ) : (
              <Shield className="w-6 h-6" />
            )}
          </div>
          <h2 className="text-lg font-bold tracking-wider text-white">NIAPOLOR VAULT</h2>
          <p className="text-xs text-gray-400 mt-1">
            {modalView === 'access_code'
              ? 'الخطوة 1 من 2 · أدخل شيفرة الوصول السرية للمتابعة'
              : modalView === 'webauthn'
              ? 'الخطوة 2 من 2 · التحقق التلقائي عبر Passkey الجهاز'
              : modalView === 'change_pin'
              ? 'تغيير رمز الـ PIN الحالي'
              : modalView === 'awaiting_approval'
              ? 'تأكيد الجهاز عبر المفتاح الرئيسي (Samsung Galaxy A05)'
              : modalView === 'phone_queue'
              ? 'وضع الهاتف الرئيسي: الموافقة التشفيرية على الأجهزة'
              : modalView === 'recovery'
              ? 'استعادة الملكية الطارئة المستقلة (Owner Recovery)'
              : 'مسار بديل · أدخل رمز الـ PIN السري للمتابعة إلى مركز التحكم'}
          </p>
        </div>

        {/* STEP 1: Secret Access Code */}
        {modalView === 'access_code' && (
          <form onSubmit={(e) => void handleAccessCodeSubmit(e)} className="space-y-4">
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-gray-300 leading-relaxed text-center">
              يبدأ الدخول الآمن بالتحقق من <strong className="text-white">شيفرة الوصول السرية</strong> ثم فتح مطالبة
              <strong className="text-[#F59E0B]"> Passkey / قفل الجهاز الرسمي </strong>
              تلقائياً للوصول المباشر إلى مركز التحكم.
            </div>
            <div>
              <label htmlFor="vault-access-code-input" className="block text-xs font-semibold text-gray-400 mb-2 text-center">
                شيفرة الوصول السرية (Secret Access Code)
              </label>
              <input
                id="vault-access-code-input"
                type="password"
                autoComplete="off"
                dir="ltr"
                value={accessCodeInput}
                disabled={lockoutTime > 0 || loading}
                onChange={(e) => setAccessCodeInput(e.target.value)}
                placeholder="أدخل شيفرة الوصول السرية..."
                className="w-full h-11 px-4 text-center text-sm font-mono bg-[#111118] border border-white/15 rounded-xl focus:border-[#F59E0B] outline-none text-[#F59E0B] shadow-inner"
              />
            </div>
            <button
              type="submit"
              disabled={loading || lockoutTime > 0}
              className="w-full py-3 rounded-xl bg-[#F59E0B] text-black font-bold text-sm hover:bg-[#F59E0B]/90 disabled:opacity-50 transition shadow-lg shadow-[#F59E0B]/20 cursor-pointer flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              <span>{loading ? 'جاري التحقق عبر الخادم...' : 'تحقق من الشيفرة والمتابعة بـ Passkey'}</span>
            </button>
          </form>
        )}

        {/* STEP 2: Automatic Genuine WebAuthn Passkey Verification */}
        {modalView === 'webauthn' && (
          <div className="space-y-4" data-testid="vault-webauthn-stage">
            <div className="p-5 rounded-xl bg-white/5 border border-[#F59E0B]/30 text-center space-y-3">
              <div className="flex items-center justify-center gap-2 text-[#F59E0B]">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-xs font-bold">جارٍ تشغيل التحقق البيومتري التلقائي عبر WebAuthn...</span>
              </div>
              <p className="text-[11px] text-gray-300 leading-relaxed">
                أكمل مطالبة <strong className="text-white">Passkey</strong> عبر نظام جهازك (مثل نمط قفل الشاشة في Samsung Galaxy A05 / Android 15) للدخول مباشرة إلى مركز التحكم دون طلب رمز PIN.
              </p>
              <p className="text-[10px] text-gray-400">
                في حال تعذر أو إلغاء Passkey فقط، سيتم تحويلك تلقائياً إلى شاشة رمز PIN البديلة.
              </p>
            </div>
          </div>
        )}

        {/* STEP 3B FALLBACK (or Change PIN): PIN Entry */}
        {((modalView === 'pin' && webauthnAttempted) || modalView === 'change_pin') && (
          <div className="space-y-4">
            {modalView === 'pin' && (
              <div
                data-testid="vault-pin-fallback-banner"
                className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 leading-relaxed text-center"
              >
                مسار الدخول الاحتياطي: يتم عرض رمز الـ PIN فقط بعد تعذر أو إلغاء مصادقة Passkey التلقائية ويُسجَّل ذلك أمنياً كـ <span className="font-mono font-bold">PIN_FALLBACK_USED</span>.
              </div>
            )}

            {modalView === 'change_pin' && (
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-2 text-center">الرمز القديم</label>
                <div className="flex justify-center gap-2" dir="ltr">
                  {oldPin.map((digit, idx) => (
                    <input
                      key={idx}
                      id={`old-pin-${idx}`}
                      type="password"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handlePinChange(idx, e.target.value, 'old')}
                      onKeyDown={(e) => handleKeyDownInput(idx, e, 'old')}
                      className="w-10 h-11 text-center text-lg font-bold bg-[#111118] border border-white/10 rounded-xl focus:border-[#F59E0B] outline-none text-[#F59E0B] font-mono shadow-inner"
                    />
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-2 text-center">
                {modalView === 'change_pin' ? 'الرمز الجديد' : 'رمز الـ PIN البديل'}
              </label>
              <div className="flex justify-center gap-2" dir="ltr">
                {pin.map((digit, idx) => (
                  <input
                    key={idx}
                    id={`pin-${idx}`}
                    type="password"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    disabled={lockoutTime > 0}
                    onChange={(e) => handlePinChange(idx, e.target.value, 'pin')}
                    onKeyDown={(e) => handleKeyDownInput(idx, e, 'pin')}
                    className="w-10 h-11 text-center text-lg font-bold bg-[#111118] border border-white/10 rounded-xl focus:border-[#F59E0B] outline-none text-[#F59E0B] font-mono shadow-inner"
                  />
                ))}
              </div>
            </div>

            {modalView === 'change_pin' && (
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-2 text-center mt-3">تأكيد الرمز الجديد</label>
                <div className="flex justify-center gap-2" dir="ltr">
                  {confirmPin.map((digit, idx) => (
                    <input
                      key={idx}
                      id={`pin-conf-${idx}`}
                      type="password"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handlePinChange(idx, e.target.value, 'confirm')}
                      onKeyDown={(e) => handleKeyDownInput(idx, e, 'confirm')}
                      className="w-10 h-11 text-center text-lg font-bold bg-[#111118] border border-white/10 rounded-xl focus:border-[#F59E0B] outline-none text-[#F59E0B] font-mono shadow-inner"
                    />
                  ))}
                </div>
              </div>
            )}

            {pinChangeRemoteChallenge && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 text-center space-y-1">
                <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                <p>طلب تغيير الـ PIN بانتظار موافقة Samsung Galaxy A05...</p>
              </div>
            )}

            <button
              type="button"
              disabled={loading || lockoutTime > 0}
              onClick={() => void handleConfirmSubmit()}
              className="w-full mt-5 py-3 rounded-xl bg-[#F59E0B] text-black font-bold text-sm hover:bg-[#F59E0B]/90 disabled:opacity-50 transition shadow-lg shadow-[#F59E0B]/20 cursor-pointer"
            >
              {loading ? 'جاري التحقق عبر الخادم...' : modalView === 'change_pin' ? 'تأكيد وتغيير الرمز' : 'تأكيد الدخول بالـ PIN البديل'}
            </button>

            {modalView === 'pin' && (
              <div className="pt-2 flex flex-col gap-2 border-t border-white/10">
                {webauthnCanRetry && hasPendingVaultGateToken() && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void openVaultWithAutoWebAuthn()}
                    className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-[#F59E0B]/30 text-xs font-semibold text-[#F59E0B] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    <span>إعادة محاولة التحقق عبر Passkey</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    clearPendingVaultGateToken();
                    openModal('access_code');
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-300 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 text-gray-400" />
                  <span>العودة لإدخال شيفرة الوصول السرية</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: Awaiting Cross-Device Master Key Approval */}
        {modalView === 'awaiting_approval' && pendingApproval && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-white/5 border border-[#F59E0B]/30 text-center space-y-2">
              <Loader2 className="w-6 h-6 text-[#F59E0B] animate-spin mx-auto" />
              <p className="text-xs font-bold text-white">
                {pendingApproval.hasActiveMasterKey
                  ? 'بانتظار موافقة وتوقيع المفتاح الرئيسي (Samsung Galaxy A05)'
                  : 'هذا الجهاز غير مسجل في قائمة الأجهزة الموثوقة'}
              </p>
              <p className="text-[11px] text-gray-400 leading-relaxed">
                {pendingApproval.hasActiveMasterKey
                  ? 'افتح NIAPOLOR على جهازك الرئيسي واضغط «وضع الهاتف الرئيسي: الموافقة على جهاز معلق» ثم وقّع بالبصمة.'
                  : 'يلزم موافقة الجهاز الرئيسي الموثوق. تم إرسال تنبيه أمني إلى بريد المالك للإبلاغ فقط.'}
              </p>
            </div>

            <div>
              <label className="block text-[11px] text-gray-400 mb-1">اسم الجهاز عند الحفظ كجهاز موثوق (اختياري)</label>
              <input
                type="text"
                value={trustDeviceLabel}
                onChange={(e) => setTrustDeviceLabel(e.target.value)}
                placeholder="مثال: حاسوب المكتب الشخصي"
                className="w-full text-xs py-2.5 px-3 rounded-xl bg-[#111118] border border-white/10 text-white"
              />
            </div>

            {pendingApproval.hasActiveMasterKey && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleDirectSignWithThisPhone()}
                className="w-full py-2.5 px-4 rounded-xl bg-[#F59E0B] text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Fingerprint className="w-4 h-4" />
                <span>التوقيع مباشرة بهذا الجهاز الرئيسي</span>
              </button>
            )}

            <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-gray-300 leading-relaxed">
              تنبيه: البريد الإلكتروني (Gmail) مخصص للإشعارات فقط ولا يملك صلاحية توثيق أو فتح أي جهاز جديد.
            </div>
          </div>
        )}

        {/* VIEW 4: Master Key Phone Approval Queue */}
        {modalView === 'phone_queue' && (
          <div className="space-y-4">
            {!phoneAuthToken ? (
              <div className="space-y-3">
                <p className="text-xs text-gray-300 leading-relaxed text-center">
                  قم بالتحقق الحيوي عبر نظام مفاتيح <strong className="text-white">Samsung Galaxy A05</strong> لعرض والموافقة على طلبات الدخول المعلقة من الأجهزة الأخرى.
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleOpenPhoneQueue()}
                  className="w-full py-3 px-4 rounded-xl bg-[#F59E0B] text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{loading ? 'جاري التحقق الحيوي...' : 'فتح قائمة الطلبات بالبصمة / قفل الشاشة'}</span>
                </button>
              </div>
            ) : phoneQueueItems.length === 0 ? (
              <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-300 text-center">
                لا توجد طلبات دخول معلقة حالياً.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {phoneQueueItems.map((item) => (
                  <div key={item.approvalId} className="p-3.5 rounded-xl bg-white/5 border border-[#F59E0B]/30 space-y-2">
                    <div className="text-xs font-bold text-white">{item.requestDevice.defaultName}</div>
                    <div className="text-[11px] font-mono text-gray-400">
                      IP: {item.requestDevice.ip} · {item.requestDevice.browser} · {item.requestDevice.userAgentSummary}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handlePhoneQueueDecision(item, 'approve', false)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>موافقة بالبصمة</span>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handlePhoneQueueDecision(item, 'approve', true)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#F59E0B] text-black text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <span>موافقة + حفظ الجهاز</span>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handlePhoneQueueDecision(item, 'reject', false)}
                        className="px-2.5 py-1.5 rounded-lg bg-red-600/80 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>رفض</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* VIEW 5: Independent Emergency Owner Recovery */}
        {modalView === 'recovery' && (
          <div className="space-y-3">
            {recoveryOnboardingToken ? (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3 text-center">
                <p className="text-xs font-bold text-emerald-300">
                  تمت استعادة السيادة وإبطال جميع الجلسات والمفاتيح السابقة بنجاح ✓
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleRegisterReplacementMasterKeyAfterRecovery()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#F59E0B] text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>تسجيل هذا الهاتف كمفتاح رئيسي بديل الآن</span>
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleExecuteEmergencyRecovery(e)} className="space-y-3">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-gray-300 leading-relaxed">
                  بريد المالك المقفل: <strong className="font-mono text-white">{recoveryInfo?.ownerEmailMasked || '...'}</strong>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleInitiateEmergencyRecovery()}
                  className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span>طلب رمز استعادة إلى البريد الرسمي</span>
                </button>

                {recoveryChallengeId && (
                  <input
                    type="text"
                    value={recoveryEmailOtp}
                    onChange={(e) => setRecoveryEmailOtp(e.target.value)}
                    placeholder="رمز البريد الإلكتروني (6 أرقام)"
                    dir="ltr"
                    className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10 font-mono"
                  />
                )}

                <input
                  type="text"
                  value={recoveryCodeInput}
                  onChange={(e) => setRecoveryCodeInput(e.target.value)}
                  placeholder="أو رمز الاستعادة الطارئ (8 أرقام)"
                  dir="ltr"
                  className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10 font-mono"
                />

                <input
                  type="password"
                  value={recoveryPassphraseInput}
                  onChange={(e) => setRecoveryPassphraseInput(e.target.value)}
                  placeholder="أو عبارة التحقق المستقلة للمالك (14+ محرفاً)"
                  className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    maxLength={6}
                    value={recoveryNewPin}
                    onChange={(e) => setRecoveryNewPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="PIN جديد (6 أرقام)"
                    dir="ltr"
                    className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10 font-mono"
                  />
                  <input
                    type="password"
                    value={recoveryNewAccessCode}
                    onChange={(e) => setRecoveryNewAccessCode(e.target.value)}
                    placeholder="شيفرة دخول سرية جديدة"
                    className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-[#F59E0B] text-black text-xs font-bold cursor-pointer"
                >
                  {loading ? 'جاري التنفيذ...' : 'استعادة الملكية وإلغاء الجلسات المخترقة'}
                </button>

                <div className="pt-3 border-t border-white/10 space-y-2">
                  <div className="text-[11px] text-gray-400">
                    في حال فقدان جميع عوامل الاستعادة الثانوية، البريد وحده لا يكفي — أرسل طلب مراجعة يدوية:
                  </div>
                  {manualReviewSubmittedId ? (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 font-mono">
                      Pending Manual Review ({manualReviewSubmittedId})
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={manualReviewReason}
                        onChange={(e) => setManualReviewReason(e.target.value)}
                        placeholder="سبب طلب المراجعة اليدوية..."
                        className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10"
                      />
                      <input
                        type="text"
                        value={manualReviewContactNote}
                        onChange={(e) => setManualReviewContactNote(e.target.value)}
                        placeholder="ملاحظة تواصل موثقة (اختياري)"
                        className="w-full text-xs py-2 px-3 rounded-xl bg-[#111118] border border-white/10"
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleSubmitManualRecoveryReview()}
                        className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold cursor-pointer"
                      >
                        تقديم طلب مراجعة يدوية (Pending Manual Review)
                      </button>
                    </div>
                  )}
                </div>
              </form>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs text-center flex items-center justify-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs text-center flex items-center justify-center gap-2 font-medium">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {lockoutTime > 0 && (
          <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs text-center font-mono">
            تم تجميد النظام مؤقتاً. انتظر {lockoutTime} ثانية...
          </div>
        )}

        <div className="mt-5 flex items-center justify-between text-xs pt-2 border-t border-white/5">
          {modalView === 'awaiting_approval' ? (
            <button
              type="button"
              onClick={() => {
                clearPendingVaultGateToken();
                openModal('access_code');
              }}
              className="text-[#F59E0B] hover:underline cursor-pointer"
            >
              العودة لبداية الدخول
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => {
              stopPolling();
              setIsModalOpen(false);
              setModalView('access_code');
              setAccessCodeInput('');
              webauthnAttemptedRef.current = false;
              setWebauthnAttempted(false);
              setWebauthnCanRetry(false);
              setWebauthnFallbackReason('');
              clearPendingVaultGateToken();
            }}
            className="text-gray-400 hover:text-white transition cursor-pointer"
          >
            إلغاء وإخفاء
          </button>
        </div>
      </div>
    </div>
  );
}
