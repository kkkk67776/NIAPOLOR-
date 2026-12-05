import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Smartphone,
  Laptop,
  Tablet,
  KeyRound,
  Fingerprint,
  Mail,
  RefreshCw,
  Trash2,
  Ban,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Download,
  Lock,
  LogOut,
  History,
  Send,
  Edit3,
  Clock,
  Check,
  X,
  Database,
  Loader2,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  fetchOwnerSecurityOverview,
  registerMasterKeyFlow,
  transferPrimaryMasterKeyFlow,
  obtainMasterKeyStepUpProof,
  createCrossDeviceMasterKeyChallenge,
  pollMasterKeyApprovalStatus,
  completeMasterKeyApprovalLogin,
  revokeMasterKeyServer,
  decideMasterKeyApprovalServer,
  fetchOwnerPersistentSessions,
  revokeSingleSessionServer,
  refreshSessionTokenServer,
  logoutAllDevices,
  registerTrustedDeviceServer,
  renameTrustedDeviceServer,
  revokeTrustedDeviceServer,
  removeTrustedDeviceServer,
  sendOwnerEmailVerifyOtp,
  verifyOwnerEmailOtp,
  requestOwnerEmailChange,
  confirmOwnerEmailChange,
  regenerateRecoveryCodesServer,
  setIndependentPassphraseServer,
  updateOwnerProtectionSettingsServer,
  requestSecurityExportServer,
  downloadSecurityExportServer,
  resolveManualRecoveryReviewServer,
  type OwnerSecurityOverview,
  type SecurityAuditLogEntry,
  type PendingMasterKeyApprovalSummary,
  type SensitiveOwnerProofPayload,
} from '../../lib/security';
import { checkMasterKeyPlatformSupport, type MasterKeyWebAuthnSupport } from '../../lib/webauthnMasterKey';

interface OwnerSecurityCenterProps {
  onNavigateToCredentials?: () => void;
}

type PendingStepUpAction = {
  actionLabel: string;
  title: string;
  executeWithProof: (proofs: SensitiveOwnerProofPayload) => Promise<void>;
};

export const OwnerSecurityCenter: React.FC<OwnerSecurityCenterProps> = ({
  onNavigateToCredentials,
}) => {
  const { language, t } = useStore();
  const copy = t.ownerSecurityCenter;
  const isRtl = language === 'ar';

  const [overview, setOverview] = useState<OwnerSecurityOverview | null>(null);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLogEntry[]>([]);
  const [persistence, setPersistence] = useState<Record<string, unknown> | null>(null);
  const [platformSupport, setPlatformSupport] = useState<MasterKeyWebAuthnSupport | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [statusSuccess, setStatusSuccess] = useState('');
  const [busyAction, setBusyAction] = useState('');

  // Master Key Registration Form
  const [mkLabel, setMkLabel] = useState('NIAPOLOR Master Key (Samsung Galaxy A05)');
  const [mkDeviceModel, setMkDeviceModel] = useState('Samsung Galaxy A05');
  const [mkOsLabel, setMkOsLabel] = useState('Android 15');

  // Step-Up Modal (Local biometric on phone OR cross-device remote approval)
  const [pendingStepUp, setPendingStepUp] = useState<PendingStepUpAction | null>(null);
  const [remoteChallenge, setRemoteChallenge] = useState<{
    approvalId: string;
    pollSecret: string;
    expiresAt: string;
    status: string;
  } | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  // Trusted Device Form
  const [newDeviceName, setNewDeviceName] = useState('');
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Owner Email Verification & Change
  const [verifyChallengeId, setVerifyChallengeId] = useState('');
  const [verifyOtpInput, setVerifyOtpInput] = useState('');
  const [verifyDeliveryNote, setVerifyDeliveryNote] = useState('');

  const [newOwnerEmailInput, setNewOwnerEmailInput] = useState('');
  const [changeEmailChallengeId, setChangeEmailChallengeId] = useState('');
  const [changeEmailConfirmToken, setChangeEmailConfirmToken] = useState('');
  const [changeEmailOtpInput, setChangeEmailOtpInput] = useState('');
  const [changeEmailDeliveryNote, setChangeEmailDeliveryNote] = useState('');

  // Recovery Codes & Independent Passphrase
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [codesCopied, setCodesCopied] = useState(false);
  const [passphraseInput, setPassphraseInput] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');

  // Revoke Lost Master Key Modal with Recovery Factor
  const [revokeTargetKeyId, setRevokeTargetKeyId] = useState<string | null>(null);
  const [revokeRecoveryCode, setRevokeRecoveryCode] = useState('');
  const [revokePassphrase, setRevokePassphrase] = useState('');

  const flashSuccess = (msg: string) => {
    setStatusError('');
    setStatusSuccess(msg);
    window.setTimeout(() => setStatusSuccess((curr) => (curr === msg ? '' : curr)), 6000);
  };

  const flashError = (msg: string) => {
    setStatusSuccess('');
    setStatusError(msg);
  };

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const res = await fetchOwnerSecurityOverview();
    if (res.success && res.overview) {
      setOverview(res.overview);
      setAuditLogs(Array.isArray(res.auditLogs) ? res.auditLogs : []);
      setPersistence(res.persistence || null);
      if (!silent) setStatusError('');
    } else if (!silent) {
      setStatusError(res.error || 'تعذر تحميل بيانات مركز أمان المالك.');
    }
    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    void loadOverview(false);
    void checkMasterKeyPlatformSupport().then(setPlatformSupport);
    const timer = window.setInterval(() => {
      void loadOverview(true);
    }, 15000);
    return () => {
      window.clearInterval(timer);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [loadOverview]);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setRemoteChallenge(null);
  };

  const runWithMasterKeyAuth = async (
    actionLabel: string,
    title: string,
    executeWithProof: (proofs: SensitiveOwnerProofPayload) => Promise<void>
  ) => {
    if (!overview?.hasActiveMasterKey) {
      await executeWithProof({});
      return;
    }
    setPendingStepUp({ actionLabel, title, executeWithProof });
    setRemoteChallenge(null);
  };

  const handleStepUpDirectBiometric = async () => {
    if (!pendingStepUp) return;
    setBusyAction('stepup_direct');
    setStatusError('');
    const res = await obtainMasterKeyStepUpProof(pendingStepUp.actionLabel);
    setBusyAction('');
    if (!res.success || !res.masterKeyProof) {
      flashError(
        res.error ||
          'تعذر التوقيع من هذا المتصفح مباشرة. إذا كنت على الحاسوب، استخدم «طلب موافقة من هاتف Samsung Galaxy A05» أدناه.'
      );
      return;
    }
    const action = pendingStepUp;
    setPendingStepUp(null);
    stopPolling();
    await action.executeWithProof({ masterKeyProof: res.masterKeyProof });
  };

  const handleStepUpRemotePhone = async () => {
    if (!pendingStepUp) return;
    setBusyAction('stepup_remote');
    setStatusError('');
    const ch = await createCrossDeviceMasterKeyChallenge(pendingStepUp.actionLabel);
    setBusyAction('');
    if (!ch.success || !ch.approvalId || !ch.pollSecret) {
      flashError(ch.error || 'تعذر إنشاء طلب موافقة عن بُعد.');
      return;
    }

    const approvalId = ch.approvalId;
    const pollSecret = ch.pollSecret;
    setRemoteChallenge({
      approvalId,
      pollSecret,
      expiresAt: ch.expiresAt || '',
      status: 'pending',
    });

    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    pollTimerRef.current = window.setInterval(async () => {
      const st = await pollMasterKeyApprovalStatus(approvalId, pollSecret);
      if (!st.success) return;
      if (st.status === 'approved') {
        if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
        const comp = await completeMasterKeyApprovalLogin({ approvalId, pollSecret });
        if (comp.success && comp.masterKeyProof && pendingStepUp) {
          const action = pendingStepUp;
          setPendingStepUp(null);
          setRemoteChallenge(null);
          await action.executeWithProof({ masterKeyProof: comp.masterKeyProof });
        } else {
          flashError(comp.error || 'تعذر استكمال تصريح المفتاح الرئيسي.');
          setRemoteChallenge(null);
        }
      } else if (st.status === 'rejected' || st.status === 'expired') {
        if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
        setRemoteChallenge(null);
        flashError(st.status === 'rejected' ? 'تم رفض العملية من الهاتف الرئيسي.' : 'انتهت مهلة الموافقة.');
      }
    }, 2000);
  };

  const handleRegisterMasterKey = async (isReplacement: boolean) => {
    if (isReplacement && overview?.hasActiveMasterKey) {
      await runWithMasterKeyAuth(
        'transfer_primary_device',
        copy.replaceMasterKeyBtn,
        async (proofs) => {
          setBusyAction('register_mk');
          const res = await transferPrimaryMasterKeyFlow({
            label: mkLabel.trim() || 'NIAPOLOR Primary Master Key',
            deviceModelLabel: mkDeviceModel.trim() || 'Samsung Galaxy A05',
            osLabel: mkOsLabel.trim() || 'Android 15',
            ...proofs,
          });
          setBusyAction('');
          if (!res.success) {
            flashError(res.error || 'تعذر النقل الذري للجهاز الرئيسي.');
            return;
          }
          flashSuccess(
            res.message ||
              `تم النقل الذري للجهاز الرئيسي وإبطال ${res.revokedOldCount || 0} جهاز سابق مع بدء فترة الانتظار (7 أيام) ✓`
          );
          await loadOverview(true);
        }
      );
      return;
    }

    const executeReg = async (proofs: SensitiveOwnerProofPayload) => {
      setBusyAction('register_mk');
      const res = await registerMasterKeyFlow({
        label: mkLabel.trim() || 'NIAPOLOR Master Key (Samsung Galaxy A05)',
        deviceModelLabel: mkDeviceModel.trim() || 'Samsung Galaxy A05',
        osLabel: mkOsLabel.trim() || 'Android 15',
        isReplacement,
        ...proofs,
      });
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'تعذر تسجيل المفتاح الرئيسي.');
        return;
      }
      flashSuccess('تم تسجيل الجهاز الرئيسي (Primary Device) بنجاح وربطه بنظام مفاتيح الجهاز ✓');
      await loadOverview(true);
    };

    if (overview?.hasActiveMasterKey) {
      await runWithMasterKeyAuth(
        'register_additional_master_key',
        copy.registerMasterKeyBtn,
        executeReg
      );
    } else {
      await executeReg({});
    }
  };

  const handleDecideApproval = async (
    approval: PendingMasterKeyApprovalSummary,
    decision: 'approve' | 'reject',
    trustDevice = false
  ) => {
    setBusyAction(`decide_${approval.approvalId}`);
    const res = await decideMasterKeyApprovalServer({
      approval,
      decision,
      trustDevice,
    });
    setBusyAction('');
    if (!res.success) {
      flashError(res.error || 'تعذر تنفيذ القرار على طلب الجهاز المعلق.');
      return;
    }
    flashSuccess(res.message || 'تم تنفيذ القرار التشفيري بنجاح ✓');
    await loadOverview(true);
  };

  const handleRevokeMasterKey = async (keyId: string, useRecoveryFactors = false) => {
    if (useRecoveryFactors) {
      setBusyAction(`revoke_mk_${keyId}`);
      const res = await revokeMasterKeyServer({
        keyId,
        reason: 'OWNER_REPLACED_LOST_DEVICE',
        recoveryCode: revokeRecoveryCode.trim() || undefined,
        ownerPassphrase: revokePassphrase.trim() || undefined,
      });
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'فشل إبطال المفتاح الرئيسي.');
        return;
      }
      setRevokeTargetKeyId(null);
      setRevokeRecoveryCode('');
      setRevokePassphrase('');
      flashSuccess(res.message || 'تم إبطال المفتاح الرئيسي بنجاح ✓');
      await loadOverview(true);
      return;
    }

    await runWithMasterKeyAuth('revoke_master_key', copy.revokeMasterKeyBtn, async (proofs) => {
      setBusyAction(`revoke_mk_${keyId}`);
      const res = await revokeMasterKeyServer({
        keyId,
        reason: 'OWNER_MANUAL_REVOCATION',
        ...proofs,
      });
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'تعذر إبطال المفتاح الرئيسي.');
        return;
      }
      flashSuccess(res.message || 'تم إبطال المفتاح الرئيسي بنجاح ✓');
      await loadOverview(true);
    });
  };

  const handleRegisterCurrentDevice = async () => {
    await runWithMasterKeyAuth('register_trusted_device', copy.registerCurrentDeviceBtn, async (proofs) => {
      setBusyAction('register_device');
      const res = await registerTrustedDeviceServer({
        confirmTrust: true,
        name: newDeviceName.trim() || undefined,
        ...proofs,
      });
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'تعذر توثيق الجهاز الحالي.');
        return;
      }
      setNewDeviceName('');
      flashSuccess(`تم تسجيل وتوثيق الجهاز (${res.device?.name || ''}) بنجاح ✓`);
      await loadOverview(true);
    });
  };

  const handleRenameDevice = async (deviceId: string) => {
    if (!renameValue.trim()) return;
    setBusyAction(`rename_${deviceId}`);
    const res = await renameTrustedDeviceServer(deviceId, renameValue.trim());
    setBusyAction('');
    if (!res.success) {
      flashError(res.error || 'تعذر إعادة تسمية الجهاز.');
      return;
    }
    setRenamingDeviceId(null);
    setRenameValue('');
    flashSuccess('تم تحديث اسم الجهاز بنجاح ✓');
    await loadOverview(true);
  };

  const handleRevokeDevice = async (deviceId: string) => {
    await runWithMasterKeyAuth('revoke_trusted_device', copy.revokeDeviceBtn, async (proofs) => {
      setBusyAction(`revoke_dev_${deviceId}`);
      const res = await revokeTrustedDeviceServer({ deviceId, ...proofs });
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'تعذر إبطال الجهاز.');
        return;
      }
      flashSuccess(`تم إبطال الجهاز وإنهاء ${res.revokedSessionsCount || 0} جلسات مرتبطة به ✓`);
      await loadOverview(true);
    });
  };

  const handleRemoveDevice = async (deviceId: string) => {
    await runWithMasterKeyAuth('remove_trusted_device', copy.removeDeviceBtn, async (proofs) => {
      setBusyAction(`del_dev_${deviceId}`);
      const res = await removeTrustedDeviceServer({ deviceId, ...proofs });
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'تعذر حذف الجهاز.');
        return;
      }
      flashSuccess('تم حذف سجل الجهاز نهائياً ✓');
      await loadOverview(true);
    });
  };

  const handleRevokeSession = async (sessionId: string) => {
    setBusyAction(`rev_sess_${sessionId}`);
    const res = await revokeSingleSessionServer(sessionId);
    setBusyAction('');
    if (!res.success) {
      flashError(res.error || 'تعذر إنهاء الجلسة.');
      return;
    }
    flashSuccess(res.message || 'تم إنهاء الجلسة المحددة ✓');
    await loadOverview(true);
  };

  const handleRotateRefreshToken = async () => {
    setBusyAction('rotate_refresh');
    const res = await refreshSessionTokenServer();
    setBusyAction('');
    if (!res.success) {
      flashError(res.error || 'تعذر تدوير رمز التحديث.');
      return;
    }
    flashSuccess(`تم تدوير رمز التحديث بنجاح (الجيل #${res.refreshGeneration || 1}) ✓`);
    const sess = await fetchOwnerPersistentSessions();
    if (sess.success && overview) {
      setOverview({ ...overview, activeSessions: sess.sessions });
    }
  };

  const handleLogoutAllDevices = async () => {
    setBusyAction('logout_all');
    const ok = await logoutAllDevices();
    setBusyAction('');
    if (ok) {
      window.location.href = '/';
    } else {
      flashError('تعذر إنهاء الجلسات من الخادم.');
    }
  };

  const handleToggleMultiDeviceEnforcement = async (nextVal: boolean) => {
    await runWithMasterKeyAuth(
      'update_protection_settings',
      nextVal ? 'تفعيل إلزامية التحقق للأجهزة الجديدة' : 'تعديل إعداد التحقق متعدد الأجهزة',
      async (proofs) => {
        setBusyAction('toggle_enforce');
        const res = await updateOwnerProtectionSettingsServer({
          enforceTrustedDeviceVerification: nextVal,
          ...proofs,
        });
        setBusyAction('');
        if (!res.success) {
          flashError(res.error || 'تعذر تحديث إعداد حماية الأجهزة.');
          return;
        }
        flashSuccess('تم تحديث سياسة التحقق متعدد الأجهزة بنجاح ✓');
        await loadOverview(true);
      }
    );
  };

  const handleSendEmailVerifyOtp = async () => {
    setBusyAction('send_verify_email');
    setVerifyDeliveryNote('');
    const res = await sendOwnerEmailVerifyOtp();
    setBusyAction('');
    const accepted = Boolean(res.success && (res.delivery?.sent || res.delivery?.delivered));
    if (!accepted) {
      setVerifyChallengeId('');
      const msg =
        res.delivery?.status === 'not_configured' || res.code === 'EMAIL_PROVIDER_NOT_CONFIGURED'
          ? 'لم يتم الإرسال الفعلي لأن مزود البريد الخادمي غير مهيأ بعد (RESEND_API_KEY / BREVO_API_KEY / SECURITY_MAIL_WEBHOOK_URL).'
          : res.error || res.delivery?.error || 'فشل إرسال رمز تأكيد البريد عبر مزود البريد الخادمي.';
      setVerifyDeliveryNote(msg);
      flashError(msg);
      return;
    }
    setVerifyChallengeId(res.challengeId || '');
    const okMsg = `تم إرسال رمز من 6 أرقام إلى ${res.emailMasked} عبر ${res.delivery?.provider || 'server'}.`;
    setVerifyDeliveryNote(okMsg);
    flashSuccess(okMsg);
  };

  const handleVerifyEmailOtp = async () => {
    if (!verifyChallengeId || !verifyOtpInput.trim()) return;
    setBusyAction('confirm_verify_email');
    const res = await verifyOwnerEmailOtp(verifyChallengeId, verifyOtpInput.trim());
    setBusyAction('');
    if (!res.success) {
      flashError(res.error || 'رمز تأكيد البريد غير صحيح.');
      return;
    }
    setVerifyChallengeId('');
    setVerifyOtpInput('');
    setVerifyDeliveryNote('');
    flashSuccess('تم تأكيد وتوثيق بريد المالك الرسمي بنجاح ✓');
    await loadOverview(true);
  };

  const handleRequestEmailChange = async () => {
    if (!newOwnerEmailInput.trim()) return;
    await runWithMasterKeyAuth('request_owner_email_change', copy.requestEmailChangeBtn, async (proofs) => {
      setBusyAction('req_email_change');
      setChangeEmailDeliveryNote('');
      const res = await requestOwnerEmailChange({
        newEmail: newOwnerEmailInput.trim(),
        ...proofs,
      });
      setBusyAction('');
      const accepted = Boolean(res.success && (res.delivery?.sent || res.delivery?.delivered));
      if (!accepted) {
        setChangeEmailChallengeId('');
        setChangeEmailConfirmToken('');
        const msg =
          res.delivery?.status === 'not_configured' || res.code === 'EMAIL_PROVIDER_NOT_CONFIGURED'
            ? 'مزود البريد الخادمي غير مضبوط حالياً (RESEND_API_KEY / BREVO_API_KEY / SECURITY_MAIL_WEBHOOK_URL)؛ يلزم إرسال حقيقي لإتمام تأكيد البريد الجديد.'
            : res.error || res.delivery?.error || 'تعذر إرسال رمز التحقق إلى البريد الجديد.';
        setChangeEmailDeliveryNote(msg);
        flashError(msg);
        return;
      }
      setChangeEmailChallengeId(res.challengeId || '');
      setChangeEmailConfirmToken(res.confirmToken || '');
      const okMsg = `تم إرسال رمز تحقق إلى البريد الجديد (${res.emailMasked}) عبر ${res.delivery?.provider || 'server'}.`;
      setChangeEmailDeliveryNote(okMsg);
      flashSuccess(okMsg);
    });
  };

  const handleConfirmEmailChange = async () => {
    if (!changeEmailChallengeId || !changeEmailConfirmToken || !changeEmailOtpInput.trim()) return;
    setBusyAction('confirm_email_change');
    const res = await confirmOwnerEmailChange({
      newEmail: newOwnerEmailInput.trim(),
      challengeId: changeEmailChallengeId,
      confirmToken: changeEmailConfirmToken,
      otpCode: changeEmailOtpInput.trim(),
    });
    setBusyAction('');
    if (!res.success) {
      flashError(res.error || 'تعذر تأكيد البريد الجديد.');
      return;
    }
    setNewOwnerEmailInput('');
    setChangeEmailChallengeId('');
    setChangeEmailConfirmToken('');
    setChangeEmailOtpInput('');
    setChangeEmailDeliveryNote('');
    flashSuccess(`تم تغيير بريد المالك الرسمي بنجاح إلى ${res.ownerEmail} ✓`);
    await loadOverview(true);
  };

  const handleRegenerateRecoveryCodes = async () => {
    await runWithMasterKeyAuth('regenerate_recovery_codes', copy.regenerateRecoveryCodesBtn, async (proofs) => {
      setBusyAction('regen_codes');
      const res = await regenerateRecoveryCodesServer(proofs);
      setBusyAction('');
      if (!res.success || !res.recoveryCodes) {
        flashError(res.error || 'تعذر توليد رموز الاستعادة.');
        return;
      }
      setGeneratedCodes(res.recoveryCodes);
      setCodesCopied(false);
      flashSuccess(
        res.message || 'تم توليد 10 رموز طوارئ رقمية (8 أرقام) وإبطال القديمة — احتفظ بها فوراً لأنها لن تُعرض مجدداً ✓'
      );
      await loadOverview(true);
    });
  };

  const handleSavePassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphraseInput.trim().length < 14) {
      flashError('عبارة التحقق المستقلة يجب أن تتكون من 14 محرفاً على الأقل.');
      return;
    }
    if (passphraseInput.trim() !== passphraseConfirm.trim()) {
      flashError('عبارتا التحقق غير متطابقتين.');
      return;
    }
    await runWithMasterKeyAuth('set_owner_passphrase', copy.savePassphraseBtn, async (proofs) => {
      setBusyAction('save_passphrase');
      const res = await setIndependentPassphraseServer(passphraseInput.trim(), proofs);
      setBusyAction('');
      if (!res.success) {
        flashError(res.error || 'تعذر حفظ عبارة المالك.');
        return;
      }
      setPassphraseInput('');
      setPassphraseConfirm('');
      flashSuccess(res.message || 'تم حفظ عبارة المالك المستقلة بنجاح ✓');
      await loadOverview(true);
    });
  };

  const triggerJsonDownload = (payload: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRequestSecurityExport = async () => {
    setBusyAction('request_export');
    const reqRes = await requestSecurityExportServer();
    if (!reqRes.success || !reqRes.exportId) {
      setBusyAction('');
      flashError(reqRes.error || 'تعذر طلب تصدير بيانات الأمان.');
      return;
    }
    if (reqRes.delayed) {
      setBusyAction('');
      flashSuccess(
        reqRes.message ||
          'هذا الجهاز غير موثوق — تم حجز طلب التصدير لمدة 7 أيام قبل السماح بالتنزيل.'
      );
      await loadOverview(true);
      return;
    }
    const dlRes = await downloadSecurityExportServer(reqRes.exportId);
    setBusyAction('');
    if (!dlRes.success) {
      flashError(dlRes.error || 'تعذر تنزيل حزمة بيانات الأمان.');
      return;
    }
    triggerJsonDownload(dlRes, `niapolor-security-export-${new Date().toISOString().slice(0, 10)}.json`);
    flashSuccess('تم تنزيل حزمة بيانات الأمان من الجهاز الموثوق بنجاح ✓');
    await loadOverview(true);
  };

  const handleDownloadPendingExport = async (exportId: string) => {
    setBusyAction(`dl_export_${exportId}`);
    const dlRes = await downloadSecurityExportServer(exportId);
    setBusyAction('');
    if (!dlRes.success) {
      flashError(dlRes.error || 'لم تكتمل مدة الانتظار الإلزامية (7 أيام) بعد.');
      return;
    }
    triggerJsonDownload(dlRes, `niapolor-security-export-${exportId.slice(0, 10)}.json`);
    flashSuccess('تم تنزيل حزمة بيانات الأمان بنجاح ✓');
    await loadOverview(true);
  };

  const handleResolveManualRecovery = async (
    requestId: string,
    decision: 'approved_by_owner' | 'rejected'
  ) => {
    await runWithMasterKeyAuth(
      `resolve_manual_recovery_${decision}`,
      decision === 'approved_by_owner' ? 'اعتماد طلب مراجعة يدوية' : 'رفض طلب مراجعة يدوية',
      async (proofs) => {
        setBusyAction(`manual_rev_${requestId}`);
        const res = await resolveManualRecoveryReviewServer(requestId, decision, proofs);
        setBusyAction('');
        if (!res.success) {
          flashError(res.error || 'تعذر تحديث حالة طلب المراجعة اليدوية.');
          return;
        }
        flashSuccess('تم تحديث حالة طلب المراجعة اليدوية بنجاح ✓');
        await loadOverview(true);
      }
    );
  };

  const handleCopyRecoveryCodes = async () => {
    if (!generatedCodes) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join('\n'));
      setCodesCopied(true);
      window.setTimeout(() => setCodesCopied(false), 3000);
    } catch {
      flashError('تعذر النسخ التلقائي — يمكنك نسخ الرموز يدوياً أو تحميل الملف.');
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!generatedCodes) return;
    const text = [
      'NIAPOLOR — EMERGENCY OWNER RECOVERY CODES',
      `Owner Email: ${overview?.ownerEmail || ''}`,
      `Generated At: ${new Date().toISOString()}`,
      'Single-use Argon2id protected codes (store offline safely):',
      '',
      ...generatedCodes.map((c, idx) => `${idx + 1}. ${c}`),
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `niapolor-recovery-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderDeviceIcon = (type: string) => {
    if (type === 'mobile') return <Smartphone className="w-4 h-4 text-[#FF6B00]" />;
    if (type === 'tablet') return <Tablet className="w-4 h-4 text-[#FF6B00]" />;
    return <Laptop className="w-4 h-4 text-[#FF6B00]" />;
  };

  if (loading && !overview) {
    return (
      <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-8 border border-[#E6E2D8] dark:border-[#23232A] flex items-center justify-center gap-3 text-xs font-bold">
        <Loader2 className="w-5 h-5 text-[#FF6B00] animate-spin" />
        <span>جاري تحميل مركز أمان المالك والمفتاح الرئيسي...</span>
      </div>
    );
  }

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-5">
      {/* Header Banner */}
      <div className="bg-[#0B0B0D] text-white rounded-3xl p-5 sm:p-6 border border-[#FF6B00]/30 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#FF6B00]/15 border border-[#FF6B00]/40 flex items-center justify-center text-[#FF6B00] shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight">{copy.title}</h2>
              <p className="text-xs text-gray-300 mt-1 leading-relaxed">{copy.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadOverview(false)}
            disabled={loading}
            className="self-start sm:self-auto px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث الحالة</span>
          </button>
        </div>

        {/* 1. Security Status Summary Pills */}
        {overview && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
              <div className="text-[11px] text-gray-400">حالة المفتاح الرئيسي</div>
              <div className="flex items-center gap-1.5 text-xs font-black">
                {overview.hasActiveMasterKey ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-emerald-400">{copy.masterKeyActive}</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-amber-400">{copy.masterKeyInactive}</span>
                  </>
                )}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
              <div className="text-[11px] text-gray-400">بريد الاستعادة الرسمي</div>
              <div className="flex items-center gap-1.5 text-xs font-bold font-mono truncate">
                <Mail className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                <span className="truncate">{overview.ownerEmail}</span>
              </div>
              <div className="text-[10px] font-bold">
                {overview.emailVerified ? (
                  <span className="text-emerald-400">موثّق بـ OTP ✓</span>
                ) : (
                  <span className="text-amber-400">بانتظار تأكيد OTP</span>
                )}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
              <div className="text-[11px] text-gray-400">عوامل الطوارئ المستقلة</div>
              <div className="text-xs font-black">
                {overview.recoveryCodesRemaining} / {overview.recoveryCodesTotal || 10} رموز (8 أرقام) +{' '}
                {overview.hasIndependentPassphrase ? 'عبارة 14+ ✓' : 'بدون عبارة'}
              </div>
              <div className="text-[10px] text-gray-400">
                مزود الإيميل (إشعارات فقط):{' '}
                <strong className="font-mono text-white">
                  {overview.emailDelivery.configured ? overview.emailDelivery.provider : 'غير مضبوط (unconfigured)'}
                </strong>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1">
              <div className="text-[11px] text-gray-400">قاعدة البيانات الدائمة</div>
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Database className="w-3.5 h-3.5 text-[#FF6B00]" />
                <span className="font-mono">{String(persistence?.provider || 'local')}</span>
              </div>
              <div className="text-[10px]">
                {persistence?.durable ? (
                  <span className="text-emerald-400">
                    {persistence?.cloudEnabled && persistence?.cloudVerified === true
                      ? 'تخزين سحابي دائم ومُتحقق ✓'
                      : 'تخزين دائم مؤكد ✓'}
                  </span>
                ) : persistence?.provider === 'firestore' && persistence?.cloudVerified === false ? (
                  <span className="text-red-400 font-bold">
                    اعتماد مقروء لكن فشل التحقق من اتصال Firestore ({String(persistence?.diagnosticCode || 'PROBE_FAILED')})
                  </span>
                ) : persistence?.provider === 'firestore' && persistence?.cloudVerified === null ? (
                  <span className="text-amber-400 font-bold">
                    بانتظار التحقق الفعلي من اتصال Firestore (UNVERIFIED)
                  </span>
                ) : (
                  <span className="text-amber-400">
                    وضع مؤقت/غير دائم ({String(persistence?.diagnosticCode || 'MISSING_CREDENTIALS')})
                  </span>
                )}
              </div>
              {typeof persistence?.firestoreProjectId === 'string' && persistence.firestoreProjectId && (
                <div className="text-[10px] text-gray-400 font-mono truncate">
                  {persistence.firestoreProjectId} · {String(persistence?.firestoreDatabaseId || '(default)')}
                </div>
              )}
              {typeof persistence?.lastCloudError === 'string' && persistence.lastCloudError && (
                <div className="text-[10px] text-red-400 font-bold leading-snug break-words">
                  {persistence.lastCloudError}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Feedback Alerts */}
      {statusSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusSuccess}</span>
        </div>
      )}
      {statusError && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{statusError}</span>
        </div>
      )}

      {/* 2. Primary Master Key Device (Samsung Galaxy A05 · Android 15) */}
      {overview && (
        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
            <div className="flex items-center gap-2.5">
              <Fingerprint className="w-5 h-5 text-[#FF6B00]" />
              <div>
                <h3 className="text-sm font-black">{copy.primaryDeviceLabel}</h3>
                <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">{copy.primaryDeviceModel}</p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer bg-white dark:bg-[#141418] px-3 py-1.5 rounded-xl border border-[#E6E2D8] dark:border-[#32323C]">
              <input
                type="checkbox"
                checked={overview.enforceTrustedDeviceVerification}
                disabled={busyAction === 'toggle_enforce'}
                onChange={(e) => void handleToggleMultiDeviceEnforcement(e.target.checked)}
                className="accent-[#FF6B00]"
              />
              <span>حظر أي جهاز جديد قبل موافقة المفتاح الرئيسي</span>
            </label>
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-300 leading-relaxed flex items-start gap-2">
            <Shield className="w-4 h-4 shrink-0 mt-0.5 text-[#FF6B00]" />
            <div>
              <p className="font-bold">تنويه شفاف عن Android Keystore في بيئة الويب:</p>
              <p className="text-[11px] mt-0.5">{copy.androidKeystoreNote}</p>
              {platformSupport && !platformSupport.platformAuthenticatorAvailable && (
                <p className="text-[11px] mt-1 font-bold text-red-600 dark:text-red-400">
                  {platformSupport.reasonIfUnsupported}
                </p>
              )}
            </div>
          </div>

          {overview.primaryDeviceCooldown?.cooldownActive && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 font-bold">
              <Clock className="w-4 h-4 shrink-0 text-[#FF6B00]" />
              <span>
                فترة الانتظار الإلزامية للجهاز الرئيسي (7 أيام): متبقي{' '}
                {Math.max(1, Math.ceil((overview.primaryDeviceCooldown.waitRemainingMs || 0) / (1000 * 60 * 60)))}{' '}
                ساعة قبل السماح بتوثيق أجهزة جديدة.
              </span>
            </div>
          )}

          {/* Registered Master Keys List */}
          {overview.masterKeys.length > 0 && (
            <div className="space-y-2.5">
              {overview.masterKeys.map((mk) => (
                <div
                  key={mk.keyId}
                  className={`p-4 rounded-2xl bg-white dark:bg-[#141418] border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    mk.revokedAt ? 'border-red-500/30 opacity-70' : 'border-emerald-500/30'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Smartphone className="w-4 h-4 text-[#FF6B00]" />
                      <span className="text-xs font-black">{mk.label}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#F3F1EC] dark:bg-[#23232A]">
                        {mk.deviceModelLabel} · {mk.osLabel}
                      </span>
                      {mk.revokedAt ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600">
                          مُبطَل
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600">
                          Primary نشط ✓
                        </span>
                      )}
                      {mk.isDeviceBound && !mk.revokedAt && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#FF6B00]/10 text-[#FF6B00]">
                          Device-Bound
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#7A756D] dark:text-[#8E8980] font-mono flex flex-wrap gap-x-3 gap-y-1">
                      <span>SPKI: {mk.publicKeyFingerprint.slice(0, 20)}...</span>
                      <span>SignCount: {mk.signCount}</span>
                      <span>UV: {mk.userVerified ? 'true' : 'false'}</span>
                      <span>BE/BS: {mk.backupEligible ? '1' : '0'}/{mk.backupState ? '1' : '0'}</span>
                      <span>Alg: {mk.coseAlg === -7 ? 'ES256 (P-256)' : mk.coseAlg === -8 ? 'Ed25519' : mk.coseAlg === -257 ? 'RS256' : `COSE ${mk.coseAlg}`}</span>
                    </div>
                  </div>

                  {!mk.revokedAt && (
                    <div className="flex items-center gap-2">
                      {overview.masterKeys.filter((x) => !x.revokedAt).length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeMasterKey(mk.keyId, false)}
                          disabled={busyAction === `revoke_mk_${mk.keyId}`}
                          className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 border border-red-500/30 text-[11px] font-bold cursor-pointer"
                        >
                          {copy.revokeMasterKeyBtn}
                        </button>
                      )}
                      {overview.hasSecondaryRecovery && (
                        <button
                          type="button"
                          onClick={() => setRevokeTargetKeyId(mk.keyId)}
                          className="px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold cursor-pointer"
                        >
                          إبطال عند فقدان الهاتف
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Revoke Lost Phone Form */}
          {revokeTargetKeyId && (
            <div className="p-4 rounded-2xl bg-red-500/5 border border-red-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black text-red-600">إبطال المفتاح المفقود باستخدام عامل الطوارئ المستقل</h4>
                <button type="button" onClick={() => setRevokeTargetKeyId(null)} className="text-xs text-gray-500 cursor-pointer">
                  إغلاق
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={revokeRecoveryCode}
                  onChange={(e) => setRevokeRecoveryCode(e.target.value)}
                  placeholder="رمز استعادة طوارئ (8 أرقام)"
                  dir="ltr"
                  className="text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono"
                />
                <input
                  type="password"
                  value={revokePassphrase}
                  onChange={(e) => setRevokePassphrase(e.target.value)}
                  placeholder="أو عبارة التحقق المستقلة للمالك (14+ محرفاً)"
                  className="text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418]"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleRevokeMasterKey(revokeTargetKeyId, true)}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer"
              >
                تأكيد الإبطال النهائي للمفتاح المفقود
              </button>
            </div>
          )}

          {/* Register / Atomic Primary Transfer Controls */}
          <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-bold block mb-1">اسم المفتاح</label>
                <input
                  type="text"
                  value={mkLabel}
                  onChange={(e) => setMkLabel(e.target.value)}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">طراز الجهاز</label>
                <input
                  type="text"
                  value={mkDeviceModel}
                  onChange={(e) => setMkDeviceModel(e.target.value)}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">نظام التشغيل</label>
                <input
                  type="text"
                  value={mkOsLabel}
                  onChange={(e) => setMkOsLabel(e.target.value)}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {!overview.hasActiveMasterKey ? (
                <button
                  type="button"
                  disabled={busyAction === 'register_mk'}
                  onClick={() => void handleRegisterMasterKey(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{busyAction === 'register_mk' ? 'جاري التوليد...' : copy.registerMasterKeyBtn}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction === 'register_mk'}
                  onClick={() => void handleRegisterMasterKey(true)}
                  className="px-4 py-2.5 rounded-xl bg-[#111113] dark:bg-[#23232A] hover:bg-[#FF6B00] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{busyAction === 'register_mk' ? 'جاري النقل الذري...' : `نقل الجهاز الرئيسي ذرياً (Atomic Transfer)`}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Pending Device Approval Requests */}
      {overview && (
        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#FF6B00]" />
              <h3 className="text-sm font-black">{copy.pendingApprovalsTitle}</h3>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#FF6B00]/15 text-[#FF6B00]">
              {overview.pendingApprovals.length}
            </span>
          </div>

          {overview.pendingApprovals.length === 0 ? (
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] text-xs text-[#7A756D] dark:text-[#8E8980] text-center">
              {copy.noPendingApprovals}
            </div>
          ) : (
            <div className="space-y-3">
              {overview.pendingApprovals.map((appReq) => (
                <div
                  key={appReq.approvalId}
                  className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#FF6B00]/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {renderDeviceIcon(appReq.requestDevice.deviceType)}
                      <span className="text-xs font-black">{appReq.requestDevice.defaultName}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#FF6B00]/10 text-[#FF6B00]">
                        {appReq.kind === 'device_login' ? 'دخول جهاز جديد' : `إجراء حساس: ${appReq.actionLabel || ''}`}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#7A756D] dark:text-[#8E8980] font-mono">
                      IP: {appReq.requestDevice.ip} · {appReq.requestDevice.browser} · {appReq.requestDevice.userAgentSummary}
                    </div>
                    <div className="text-[10px] text-[#7A756D] dark:text-[#8E8980]">
                      تنتهي المهلة: {new Date(appReq.expiresAt).toLocaleTimeString()}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === `decide_${appReq.approvalId}`}
                      onClick={() => void handleDecideApproval(appReq, 'approve', false)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{copy.approveSignBtn}</span>
                    </button>
                    {appReq.kind === 'device_login' && (
                      <button
                        type="button"
                        disabled={busyAction === `decide_${appReq.approvalId}`}
                        onClick={() => void handleDecideApproval(appReq, 'approve', true)}
                        className="px-3.5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{copy.approveTrustBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyAction === `decide_${appReq.approvalId}`}
                      onClick={() => void handleDecideApproval(appReq, 'reject', false)}
                      className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 border border-red-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{copy.rejectRequestBtn}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. Trusted Devices Management & 5. Active Sessions */}
      {overview && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* 4. Trusted Devices */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <Laptop className="w-5 h-5 text-[#FF6B00]" />
                <h3 className="text-sm font-black">{copy.trustedDevicesTitle}</h3>
              </div>
              <span className="text-[11px] font-mono text-[#7A756D]">{overview.trustedDevices.length}</span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newDeviceName}
                onChange={(e) => setNewDeviceName(e.target.value)}
                placeholder="اسم مخصص لهذا الجهاز (اختياري)..."
                className="flex-1 text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418]"
              />
              <button
                type="button"
                disabled={busyAction === 'register_device'}
                onClick={() => void handleRegisterCurrentDevice()}
                className="px-3.5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold cursor-pointer shrink-0"
              >
                {copy.registerCurrentDeviceBtn}
              </button>
            </div>

            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {overview.trustedDevices.length === 0 ? (
                <p className="text-xs text-[#7A756D] dark:text-[#8E8980] text-center py-4">
                  لا توجد أجهزة موثوقة مسجلة بعد.
                </p>
              ) : (
                overview.trustedDevices.map((dev) => (
                  <div
                    key={dev.deviceId}
                    className={`p-3.5 rounded-2xl bg-white dark:bg-[#141418] border space-y-2 ${
                      dev.revokedAt ? 'border-red-500/30 opacity-65' : 'border-[#E6E2D8] dark:border-[#32323C]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {renderDeviceIcon(dev.deviceType)}
                        {renamingDeviceId === dev.deviceId ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              className="text-xs py-1 px-2 rounded-lg border border-[#FF6B00] bg-transparent"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameDevice(dev.deviceId)}
                              className="px-2 py-1 rounded-lg bg-[#FF6B00] text-white text-[10px] font-bold cursor-pointer"
                            >
                              حفظ
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-black truncate">{dev.name}</span>
                        )}
                        {dev.isCurrent && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500 text-white font-bold">
                            الحالي
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingDeviceId(dev.deviceId);
                            setRenameValue(dev.name);
                          }}
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-gray-500 cursor-pointer"
                          title={copy.renameBtn}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!dev.revokedAt && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeDevice(dev.deviceId)}
                            className="p-1.5 rounded-lg hover:bg-amber-500/10 text-amber-600 cursor-pointer"
                            title={copy.revokeDeviceBtn}
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemoveDevice(dev.deviceId)}
                          className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-600 cursor-pointer"
                          title={copy.removeDeviceBtn}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-mono">
                      {dev.browser} · IP: {dev.lastIp}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 5. Active Sessions */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#FF6B00]" />
                <h3 className="text-sm font-black">{copy.activeSessionsTitle}</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction === 'rotate_refresh'}
                  onClick={() => void handleRotateRefreshToken()}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] text-[11px] font-bold cursor-pointer"
                >
                  {copy.rotateRefreshBtn}
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'logout_all'}
                  onClick={() => void handleLogoutAllDevices()}
                  className="px-3 py-1.5 rounded-xl bg-red-500/10 text-red-600 border border-red-500/30 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>{copy.logoutAllDevicesBtn}</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {overview.activeSessions.map((sess) => (
                <div
                  key={sess.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      {renderDeviceIcon(sess.deviceType)}
                      <span className="text-xs font-black truncate">{sess.deviceName}</span>
                      {sess.isCurrent && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500 text-white font-bold">
                          الجلسة الحالية
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-[#7A756D] dark:text-[#8E8980]">
                      {sess.sessionIdPrefix} · Gen #{sess.refreshGeneration} · IP: {sess.ip}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction === `rev_sess_${sess.id}`}
                    onClick={() => void handleRevokeSession(sess.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    {copy.revokeSessionBtn}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. Official Recovery Email Verification & Double-Verified Change */}
      {overview && (
        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#FF6B00]" />
              <h3 className="text-sm font-black">{copy.ownerEmailTitle}</h3>
            </div>
            <span className="text-xs font-mono font-bold">{overview.ownerEmail}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Verify Current Owner Email */}
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] space-y-3">
              <div className="text-xs font-black">تأكيد ملكية البريد الحالي عبر OTP</div>
              <button
                type="button"
                disabled={busyAction === 'send_verify_email'}
                onClick={() => void handleSendEmailVerifyOtp()}
                className="px-4 py-2 rounded-xl bg-[#111113] dark:bg-[#23232A] hover:bg-[#FF6B00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{copy.sendEmailOtpBtn}</span>
              </button>
              {verifyDeliveryNote && (
                <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] leading-relaxed">{verifyDeliveryNote}</p>
              )}
              {verifyChallengeId && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={verifyOtpInput}
                    onChange={(e) => setVerifyOtpInput(e.target.value)}
                    placeholder="أدخل رمز 6 أرقام..."
                    dir="ltr"
                    className="flex-1 text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                  />
                  <button
                    type="button"
                    disabled={busyAction === 'confirm_verify_email'}
                    onClick={() => void handleVerifyEmailOtp()}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    {copy.confirmEmailOtpBtn}
                  </button>
                </div>
              )}
            </div>

            {/* Request & Confirm Email Change */}
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] space-y-3">
              <div className="text-xs font-black">تغيير بريد الاستعادة (يتطلب المفتاح الرئيسي + OTP للبريد الجديد)</div>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={newOwnerEmailInput}
                  onChange={(e) => setNewOwnerEmailInput(e.target.value)}
                  placeholder="new-owner-email@gmail.com"
                  dir="ltr"
                  className="flex-1 text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                />
                <button
                  type="button"
                  disabled={busyAction === 'req_email_change'}
                  onClick={() => void handleRequestEmailChange()}
                  className="px-3.5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  {copy.requestEmailChangeBtn}
                </button>
              </div>
              {changeEmailDeliveryNote && (
                <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] leading-relaxed">{changeEmailDeliveryNote}</p>
              )}
              {changeEmailChallengeId && changeEmailConfirmToken && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={changeEmailOtpInput}
                    onChange={(e) => setChangeEmailOtpInput(e.target.value)}
                    placeholder="OTP البريد الجديد..."
                    dir="ltr"
                    className="flex-1 text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                  />
                  <button
                    type="button"
                    disabled={busyAction === 'confirm_email_change'}
                    onClick={() => void handleConfirmEmailChange()}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    تأكيد التغيير
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 7. Emergency Recovery Codes & Independent Passphrase */}
      {overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Recovery Codes */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#FF6B00]" />
                <h3 className="text-sm font-black">{copy.recoveryCodesTitle}</h3>
              </div>
              <span className="text-xs font-mono font-bold">
                {overview.recoveryCodesRemaining}/{overview.recoveryCodesTotal || 10}
              </span>
            </div>

            <button
              type="button"
              disabled={busyAction === 'regen_codes'}
              onClick={() => void handleRegenerateRecoveryCodes()}
              className="px-4 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold cursor-pointer"
            >
              {copy.regenerateRecoveryCodesBtn}
            </button>

            {generatedCodes && (
              <div className="p-4 rounded-2xl bg-[#0B0B0D] text-white space-y-3 border border-[#FF6B00]/40">
                <p className="text-[11px] text-amber-400 font-bold">
                  احفظ هذه الرموز الآن في مكان آمن خارج الجهاز. تُعرض مرة واحدة فقط ويتم تخزينها بـ Argon2id على الخادم!
                </p>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs" dir="ltr">
                  {generatedCodes.map((code, i) => (
                    <div key={i} className="px-2.5 py-1.5 rounded-lg bg-white/10 text-center">
                      {code}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyRecoveryCodes()}
                    className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{codesCopied ? 'تم النسخ ✓' : copy.copyAllCodesBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadRecoveryCodes}
                    className="px-3 py-1.5 rounded-xl bg-[#FF6B00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{copy.downloadCodesBtn}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Independent Owner Passphrase + 8. Recovery Readiness + 9. Credential Triggers */}
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-[#FF6B00]" />
                <h3 className="text-sm font-black">{copy.passphraseTitle}</h3>
              </div>
              <span className={`text-[11px] font-bold ${overview.hasIndependentPassphrase ? 'text-emerald-600' : 'text-amber-600'}`}>
                {overview.hasIndependentPassphrase ? 'مفعّلة ✓' : 'غير مضبوطة'}
              </span>
            </div>

            <form onSubmit={(e) => void handleSavePassphrase(e)} className="space-y-3">
              <input
                type="password"
                value={passphraseInput}
                onChange={(e) => setPassphraseInput(e.target.value)}
                placeholder="عبارة استعادة سرية للمالك فقط (14+ محرفاً)..."
                className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418]"
              />
              <input
                type="password"
                value={passphraseConfirm}
                onChange={(e) => setPassphraseConfirm(e.target.value)}
                placeholder="تأكيد العبارة السرية المستقلة..."
                className="w-full text-xs py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418]"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busyAction === 'save_passphrase'}
                  className="px-4 py-2 rounded-xl bg-[#111113] dark:bg-[#23232A] hover:bg-[#FF6B00] text-white text-xs font-bold cursor-pointer"
                >
                  {copy.savePassphraseBtn}
                </button>
                {onNavigateToCredentials && (
                  <button
                    type="button"
                    onClick={onNavigateToCredentials}
                    className="px-4 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] text-xs font-bold cursor-pointer"
                  >
                    إدارة PIN وشيفرة الدخول (محمية بـ Master Key) ←
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 9B. Post-Login Risk Assessment (Layer A) & 7-Day Security Export (Layer D) */}
      {overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-[#FF6B00]" />
                <h3 className="text-sm font-black">تقييم المخاطر بعد الدخول (Layer A)</h3>
              </div>
              {overview.lastRiskAssessment && (
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                    overview.lastRiskAssessment.level === 'high'
                      ? 'bg-red-500/15 text-red-600'
                      : overview.lastRiskAssessment.level === 'medium'
                      ? 'bg-amber-500/15 text-amber-600'
                      : 'bg-emerald-500/15 text-emerald-600'
                  }`}
                >
                  {overview.lastRiskAssessment.level.toUpperCase()} · {overview.lastRiskAssessment.score}/100
                </span>
              )}
            </div>
            {overview.lastRiskAssessment ? (
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold">القرار: {overview.lastRiskAssessment.decision}</span>
                  <span className="font-mono text-[10px] text-[#7A756D]">
                    {overview.lastRiskAssessment.authMethod}
                  </span>
                </div>
                <div className="text-[11px] text-[#7A756D] dark:text-[#8E8980] font-mono">
                  {overview.lastRiskAssessment.factors.length > 0
                    ? overview.lastRiskAssessment.factors.join(' · ')
                    : 'NO_ELEVATED_RISK_FACTORS (IP changes ignored)'}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#7A756D]">سيظهر آخر تقييم مخاطر عند تسجيل الدخول التالي.</p>
            )}
          </div>

          <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <div className="flex items-center gap-2">
                <Download className="w-5 h-5 text-[#FF6B00]" />
                <h3 className="text-sm font-black">تصدير بيانات الأمان (حظر 7 أيام غير الموثوق)</h3>
              </div>
              <button
                type="button"
                disabled={busyAction === 'request_export'}
                onClick={() => void handleRequestSecurityExport()}
                className="px-3.5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{busyAction === 'request_export' ? 'جاري التجهيز...' : 'طلب تصدير الأمان'}</span>
              </button>
            </div>
            {(overview.pendingSecurityExports || []).length > 0 && (
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {(overview.pendingSecurityExports || []).map((ex) => (
                  <div
                    key={ex.exportId}
                    className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="font-mono text-[11px]">
                      {ex.exportId} · {ex.status} · يفتح: {new Date(ex.unlockAt).toLocaleDateString()}
                    </div>
                    {ex.status !== 'downloaded' && (
                      <button
                        type="button"
                        disabled={busyAction === `dl_export_${ex.exportId}`}
                        onClick={() => void handleDownloadPendingExport(ex.exportId)}
                        className="px-2.5 py-1 rounded-lg bg-[#111113] dark:bg-[#23232A] text-white text-[11px] font-bold cursor-pointer"
                      >
                        تنزيل
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {(overview.manualRecoveryRequests || []).filter((r) => r.status === 'pending_manual_review').length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#E6E2D8] dark:border-[#23232A]">
                <div className="text-xs font-black text-amber-600">طلبات المراجعة اليدوية المعلقة</div>
                {(overview.manualRecoveryRequests || [])
                  .filter((r) => r.status === 'pending_manual_review')
                  .map((reqItem) => (
                    <div
                      key={reqItem.requestId}
                      className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-amber-500/30 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{reqItem.reason}</div>
                        <div className="text-[10px] font-mono text-[#7A756D]">{reqItem.requestId} · {reqItem.ip}</div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleResolveManualRecovery(reqItem.requestId, 'approved_by_owner')}
                          className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          اعتماد
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveManualRecovery(reqItem.requestId, 'rejected')}
                          className="px-2 py-1 rounded-lg bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          رفض
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 10. Real-Time Security Notifications & Audit Events */}
      {overview && (
        <div className="bg-[#F3F1EC] dark:bg-[#18181D] rounded-3xl p-5 sm:p-6 border border-[#E6E2D8] dark:border-[#23232A] space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
            <History className="w-5 h-5 text-[#FF6B00]" />
            <h3 className="text-sm font-black">{copy.notificationsLogTitle}</h3>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2 max-h-64 overflow-y-auto">
              <div className="text-xs font-black mb-1">إشعارات البريد الأمنية</div>
              {overview.recentNotifications.length === 0 ? (
                <p className="text-xs text-[#7A756D]">لا توجد إشعارات بريدية مسجلة بعد.</p>
              ) : (
                overview.recentNotifications.map((n) => (
                  <div key={n.id} className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">{n.subject}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${n.delivered ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'}`}>
                        {n.delivered ? `أُرسل (${n.provider})` : n.provider}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-[#7A756D]">
                      {n.toEmailMasked} · {new Date(n.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              <div className="text-xs font-black mb-1">سجل التدقيق التشفيري</div>
              {(!Array.isArray(auditLogs) || auditLogs.length === 0) ? (
                <p className="text-xs text-[#7A756D]">لا توجد أحداث تدقيق حديثة.</p>
              ) : (
                auditLogs.slice(0, 15).map((ev) => (
                  <div key={ev.id} className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[11px]">{ev.event}</span>
                      <span className="text-[10px] font-mono text-[#7A756D]">{ev.ip}</span>
                    </div>
                    <p className="text-[11px] text-[#5A5854] dark:text-[#B5B0A8]">{ev.summary}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Master Key Step-Up Verification Modal */}
      {pendingStepUp && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#0B0B0D] text-white border border-[#FF6B00]/40 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#FF6B00]/15 border border-[#FF6B00]/40 flex items-center justify-center text-[#FF6B00]">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-black">تحقق المفتاح الرئيسي مطلوب</h4>
                <p className="text-[11px] text-gray-300">{pendingStepUp.title}</p>
              </div>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              هذا الإجراء السيادي محمي بالتوقيع التشفيري لـ Master Key. إذا كنت تستخدم هاتف{' '}
              <strong className="text-white">Samsung Galaxy A05</strong> وقّع مباشرة بالبصمة، أو أرسل طلب الموافقة لهاتفك إذا كنت تعمل من حاسوب آخر.
            </p>

            {remoteChallenge ? (
              <div className="p-4 rounded-2xl bg-white/5 border border-[#FF6B00]/30 space-y-2 text-center">
                <Loader2 className="w-6 h-6 text-[#FF6B00] animate-spin mx-auto" />
                <p className="text-xs font-bold text-white">بانتظار توقيع الموافقة من هاتف Samsung Galaxy A05...</p>
                <p className="text-[11px] text-gray-400">
                  افتح صفحة NIAPOLOR على هاتفك الرئيسي واختر «وضع الهاتف الرئيسي: الموافقة على جهاز معلق» ثم وقّع بالبصمة.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busyAction === 'stepup_direct'}
                  onClick={() => void handleStepUpDirectBiometric()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{busyAction === 'stepup_direct' ? 'جاري التوقيع...' : 'التوقيع مباشرة ببصمة هذا الجهاز'}</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'stepup_remote'}
                  onClick={() => void handleStepUpRemotePhone()}
                  className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 text-[#FF6B00]" />
                  <span>إرسال طلب موافقة إلى هاتف Samsung Galaxy A05</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setPendingStepUp(null);
                stopPolling();
              }}
              className="w-full py-2 text-xs text-gray-400 hover:text-white cursor-pointer"
            >
              إلغاء العملية
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
