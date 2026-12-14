import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import Sidebar from './layout/Sidebar';
import Header from './layout/Header';
import HorizontalSubmenu from './layout/HorizontalSubmenu';
import MobileAppShell from './layout/MobileAppShell';
import MobileBottomNav from './dashboard/mobile/MobileBottomNav';
import PageRouter from './layout/PageRouter';
import GlobalModals from './layout/GlobalModals';
import ErrorBoundary from './shared/ErrorBoundary';
import CommandPalette from './layout/CommandPalette';
import GitPopupAlert from './layout/GitPopupAlert';
import GitNotificationDialog from './layout/GitNotificationDialog';
import ModuleHelpAssistant from '../help/ModuleHelpAssistant';
import { findModuleGuide } from '../help/moduleGuides';
import AIAssistant from '../help/AIAssistant';
import ParentCommunicationActions from './pages/parent-portal/ParentCommunicationActions';
import RoleOnboarding from '../help/RoleOnboarding';
import { findRoleOnboarding, getRoleOnboarding } from '../help/roleOnboardingJourneys';
import { useSetupProgress } from '../help/useSetupProgress';
import ImpersonationBanner from '../../components/ImpersonationBanner';
import { useImpersonation } from '../../contexts/ImpersonationContext';
import RotatingCompassDial from '../common/RotatingCompassDial';
import AppLevelClockInToast from './pages/hr/AppLevelClockInToast';

// Hooks
import { useNotifications } from './hooks/useNotifications';
import { useLearnerActions } from './hooks/useLearnerActions';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useUIStore } from '../../store/useUIStore';

// Bootstrap store — data pre-loaded during splash
import { useBootstrapStore } from '../../store/useBootstrapStore';
import { MOBILE_MEDIA_QUERY } from '../../constants/breakpoints';

// Utils
import { clearAllSchoolData } from '../../utils/schoolDataCleanup';
import { refreshBus } from '../../utils/refreshBus';
import axiosInstance from '../../services/api/axiosConfig';
import { cacheDelPrefix } from '../../services/api';
import { userAPI } from '../../services/api/user.api';
import { hasPageAccess, isParentPortalPage, resolveDashboardPage, userHasParentPortalAccess } from './utils/appAccess';
import { resolveLearnerSaveIntent } from './utils/learnerSaveIntent';
import { useModuleAccess } from '../../contexts/ModuleAccessContext';

const PWA_SHORTCUT_PAGES = {
  // Attendance is a viewing module for school leadership — the shortcut
  // lands on Presence & Movement Overview, not the register.
  attendance: { default: 'presence-dashboard', parent: 'parent-portal-attendance' },
  fees: { default: 'fees-collection', parent: 'parent-portal-fees' },
  messages: { default: 'comm-messages', parent: 'parent-portal-messages' },
  learners: { default: 'learners-list', parent: 'parent-portal-children' },
};

const extractApiErrorMessage = (err, fallback = 'Request failed') => {
  const data = err?.response?.data;
  if (typeof data?.error?.message === 'string' && data.error.message.trim()) return data.error.message;
  if (typeof data?.message === 'string' && data.message.trim()) return data.message;
  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    const first = data.errors[0];
    if (typeof first === 'string') return first;
    if (typeof first?.message === 'string') return first.message;
  }
  if (typeof err?.message === 'string' && err.message.trim()) return err.message;
  return fallback;
};

const extractLearner403Message = (err) => {
  const status = err?.response?.status;
  if (status !== 403) return null;
  const data = err?.response?.data || {};
  const base = typeof data?.message === 'string' && data.message.trim()
    ? data.message.trim()
    : 'You do not have permission to modify this learner record.';
  return `${base} If this is unexpected, contact an admin or headteacher to grant learner access.`;
};

/**
 * CBCGradingSystem — Orchestration Layer
 *
 * Data strategy:
 *   - On first load the SplashScreen has already pre-fetched learners,
 *     teachers, classes, streams and subjects into useBootstrapStore.
 *   - This component reads from that store so pages get data instantly.
 *   - After mutations (add/edit/delete) the relevant bootstrap slice is
 *     refreshed in the background so subsequent navigations stay current.
 */
export default function CBCGradingSystem({ user, onLogout, brandingSettings, setBrandingSettings }) {
  const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY);
  const mainContentRef = useRef(null);
  const { activeSlugs } = useModuleAccess();
  const accessUser = useMemo(() => ({ ...(user || {}), enabledApps: activeSlugs }), [activeSlugs, user]);

  // Impersonation session state
  const { isImpersonating, impersonatedUser, stopImpersonation, isLoading: impersonationLoading } = useImpersonation();
  const parentPortal = userHasParentPortalAccess(accessUser);
  const getAllowedPage = useCallback((page) => (
    hasPageAccess(accessUser, page) ? page : resolveDashboardPage(accessUser)
  ), [accessUser]);

  // ── UI State ─────────────────────────────────────────────────────────────
  const {
    sidebarOpen, setSidebarOpen,
    currentPage, setCurrentPage,
    pageParams,
  } = useUIStore();
  const hasModuleHelp = Boolean(findModuleGuide(currentPage, accessUser?.role));
  const setupJourney = useMemo(() => getRoleOnboarding(accessUser?.role), [accessUser?.role]);
  const setupProgress = useSetupProgress(setupJourney, accessUser, currentPage);

  useEffect(() => {
    const url = new URL(window.location.href);
    const shortcut = url.searchParams.get('shortcut');
    const shortcutPages = PWA_SHORTCUT_PAGES[shortcut];
    if (!shortcutPages) return;

    const requestedPage = parentPortal ? shortcutPages.parent : shortcutPages.default;
    const allowedPage = getAllowedPage(requestedPage);
    setCurrentPage(allowedPage);

    // Consume the launch intent once so refresh/back does not reopen it.
    url.searchParams.delete('shortcut');
    window.history.replaceState(
      { appPage: allowedPage, appParams: {} },
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [getAllowedPage, parentPortal, setCurrentPage]);

  // ── Hash-based page restore on refresh ───────────────────────────────────
  // The URL written by handleNavigate is:  ...#/app#pageName
  // On F5 the browser reloads the same URL. We read the second hash fragment
  // here and use it to override whatever page Zustand had in localStorage,
  // making refresh land on the exact same module the user was viewing.
  // This runs once on mount; the PWA shortcut effect above takes priority when
  // a ?shortcut= param is present (PWA launch wins over hash restore).
  useEffect(() => {
    // The full hash looks like:  #/app#fees-invoice-detail
    // Split on the second # to get the page name.
    const fullHash = window.location.hash; // e.g. "#/app#fees-invoice-detail"
    const parts = fullHash.split('#');     // ["", "/app", "fees-invoice-detail"]
    const hashPage = parts.length >= 3 ? parts[2] : null;
    if (!hashPage) return;

    const allowedPage = getAllowedPage(hashPage);
    if (allowedPage !== hashPage) return; // access denied — let the role guard redirect

    const stored = useUIStore.getState();
    if (stored.currentPage === hashPage) return; // already correct — nothing to do

    // Restore from hash — page params (except for simple list pages) will be
    // refetched by the page itself. For detail pages that need an id, the id
    // is preserved in Zustand's persisted pageParams.
    setCurrentPage(allowedPage, stored.pageParams || {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally empty — runs once on mount only
  const hasOnboardingGuide = Boolean(findRoleOnboarding(accessUser?.role, currentPage) && !setupProgress.complete);

  const isTabletOrLower = useMediaQuery('(max-width: 1023px)');

  useEffect(() => {
    if (isTabletOrLower) {
      setSidebarOpen(false);
    }
  }, [isTabletOrLower, setSidebarOpen]);

  // ── Bootstrap data (pre-loaded during splash) ────────────────────────────
  const {
    learners:  bootstrapLearners,
    teachers:  bootstrapTeachers,
    ready:     bootstrapReady,
    refreshLearners: storeRefreshLearners,
    refreshTeachers: storeRefreshTeachers,
  } = useBootstrapStore();

  // ── Local state that mirrors the bootstrap store ─────────────────────────
  // We keep local state so mutations (add/edit/delete) can optimistically
  // update the list without waiting for a round-trip.
  const [learners, setLearners]   = useState(bootstrapLearners ?? []);
  const [teachers, setTeachers]   = useState(bootstrapTeachers ?? []);
  const [parents,  setParents]    = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 50, pages: 1 });
  const [teacherPagination, setTeacherPagination] = useState({ total: 0, page: 1, limit: 50 });
  const [parentPagination, setParentPagination]   = useState({ total: 0, page: 1, limit: 20 });
  const [learnersLoading, setLearnersLoading] = useState(!bootstrapReady);

  // Sync local state when bootstrap store populates (first load or refresh)
  useEffect(() => {
    if (bootstrapLearners !== null) {
      setLearners(bootstrapLearners);
      setPagination(prev => ({ ...prev, total: bootstrapLearners.length }));
      setLearnersLoading(false);
    }
  }, [bootstrapLearners]);

  useEffect(() => {
    if (bootstrapTeachers !== null) {
      setTeachers(bootstrapTeachers);
      setTeacherPagination(prev => ({ ...prev, total: bootstrapTeachers.length }));
    }
  }, [bootstrapTeachers]);

  // ── Fetch helpers (used for re-fetch after mutations) ─────────────────────
  const fetchLearnersFromApi = useCallback(async (params = {}) => {
    setLearnersLoading(true);
    try {
      const qs = new URLSearchParams({ limit: 200, ...params }).toString();
      const res = await axiosInstance.get(`/learners?${qs}`);
      const data = res.data?.data ?? [];
      setLearners(data);
      if (res.data?.pagination) setPagination(res.data.pagination);
      // Update bootstrap store so next nav gets fresh data instantly
      storeRefreshLearners(() => Promise.resolve(data));
      return data;
    } catch (err) {
      console.error('fetchLearners error:', err);
      return [];
    } finally {
      setLearnersLoading(false);
    }
  }, [storeRefreshLearners]);

  const fetchTeachersFromApi = useCallback(async (params = {}) => {
    try {
      const queryParams = new URLSearchParams();
      queryParams.set('role', 'TEACHER');
      queryParams.set('limit', String(params?.limit || 200));
      if (params?.search) queryParams.set('search', params.search);
      if (params?.status && params.status !== 'all') queryParams.set('status', params.status);
      if (params?.page) queryParams.set('page', String(params.page));

      const res = await axiosInstance.get(`/users?${queryParams.toString()}`);
      const data = res.data?.data ?? [];
      setTeachers(data);
      if (res.data?.pagination) setTeacherPagination(res.data.pagination);
      storeRefreshTeachers(() => Promise.resolve(data));
      return data;
    } catch (err) {
      console.error('fetchTeachers error:', err);
      return teachers;
    }
  }, [teachers, storeRefreshTeachers]);

  const fetchParentsFromApi = useCallback(async (params = {}) => {
    try {
      const qs = new URLSearchParams({ limit: 200, ...params }).toString();
      const res = await axiosInstance.get(`/users/role/PARENT?${qs}`);
      const data = res.data?.data ?? [];
      const normalizedParents = data.map((parent) => {
        const fullName = [parent.firstName, parent.middleName, parent.lastName].filter(Boolean).join(' ').trim();
        const learners = Array.isArray(parent.learners) ? parent.learners : [];
        return {
          ...parent,
          name: fullName || parent.email || parent.phone || 'Parent/Guardian',
          relationship: 'Parent/Guardian',
          occupation: parent.occupation || 'N/A',
          county: parent.county || 'Nairobi',
          learners,
          learnerIds: learners.map((learner) => learner.admissionNumber).filter(Boolean)
        };
      });
      setParents(normalizedParents);
      if (res.data?.pagination) setParentPagination(res.data.pagination);
      return normalizedParents;
    } catch (err) {
      console.error('fetchParents error:', err);
      return [];
    }
  }, []);

  // ── Dialog & Modal States ─────────────────────────────────────────────────
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [confirmAction, setConfirmAction]         = useState(null);
  const [showParentModal, setShowParentModal]     = useState(false);
  const [editingParent, setEditingParent]         = useState(null);
  const [editingTeacher, setEditingTeacher]       = useState(null);
  const [editingLearner, setEditingLearner]       = useState(null);

  const notify = useNotifications();

  // ── Navigation ────────────────────────────────────────────────────────────
  const handleNavigate = useCallback((page, params = {}) => {
    // Communications opens on the inbox; notices remain a separate destination.
    const requestedPage = page === 'communication' ? 'comm-messages' : page;
    const allowedPage = getAllowedPage(requestedPage);
    if (params.learner) setEditingLearner(params.learner);
    if (allowedPage === 'learners-admissions' && !params.learner && !params.learnerId) {
      localStorage.removeItem('admission-form-draft');
      setEditingLearner(null);
    }
    if (params.teacher) setEditingTeacher(params.teacher);
    setCurrentPage(allowedPage, allowedPage === requestedPage ? params : {});
    try {
      const newUrl = `${window.location.pathname}${window.location.search}#/app#${allowedPage}`;
      window.history.pushState({ appPage: allowedPage, appParams: allowedPage === requestedPage ? params : {} }, '', newUrl);
    } catch (e) {
      console.error('History push failed:', e);
    }
  }, [getAllowedPage, setCurrentPage]);

  // Intercept browser back/forward
  useEffect(() => {
    if (!window.history.state?.appPage) {
      window.history.replaceState({ appPage: currentPage, appParams: pageParams }, '', window.location.href);
    }
    const handlePopState = (event) => {
      const state = event.state;
      if (state?.appPage) {
        const allowedPage = getAllowedPage(state.appPage);
        if (allowedPage === state.appPage && state.appParams?.learner) setEditingLearner(state.appParams.learner);
        useUIStore.setState({ currentPage: allowedPage, pageParams: allowedPage === state.appPage ? (state.appParams || {}) : {} });
      } else {
        const landingPage = resolveDashboardPage(accessUser);
        window.history.pushState({ appPage: landingPage, appParams: {} }, '', window.location.href);
        useUIStore.setState({ currentPage: landingPage, pageParams: {} });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [accessUser, getAllowedPage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user?.role === 'ACCOUNTANT' && window.location.pathname.includes('/app/accountant/dashboard')) {
      setCurrentPage('finance-dashboard');
      return;
    }
    if (user?.role === 'ACCOUNTANT' && currentPage === 'dashboard') {
      setCurrentPage('finance-dashboard');
      return;
    }
    if (String(accessUser?.role || '').toUpperCase() === 'TEACHER' && currentPage === 'dashboard') {
      const teacherLandingPage = resolveDashboardPage(accessUser);
      if (teacherLandingPage !== 'dashboard') {
        setCurrentPage(teacherLandingPage);
        return;
      }
    }
    if (!parentPortal && isParentPortalPage(currentPage)) {
      setCurrentPage(resolveDashboardPage(accessUser));
      return;
    }
    // Redirect parents away from the generic dashboard to the parent portal home.
    if (parentPortal && currentPage === 'dashboard') {
      setCurrentPage('parent-portal-home');
      return;
    }
    if (!hasPageAccess(accessUser, currentPage)) {
      setCurrentPage(resolveDashboardPage(accessUser));
    }
  }, [accessUser, currentPage, parentPortal, setCurrentPage]);

  // Lazy-load parents on first visit to a parents page
  const parentsLoaded = useRef(false);
  useEffect(() => {
    const parentsPages = ['parents-list', 'parent-profile', 'dashboard'];
    if (!parentPortal && parentsPages.includes(currentPage) && !parentsLoaded.current) {
      parentsLoaded.current = true;
      fetchParentsFromApi();
    }
  }, [currentPage, parentPortal, fetchParentsFromApi]);

  // ── Learner mutation helpers ───────────────────────────────────────────────
  const createLearner = useCallback(async (data) => {
    try {
      const res = await axiosInstance.post('/learners', data);
      if (res.data?.success) {
        await fetchLearnersFromApi(); // refresh the list
        return { success: true, data: res.data.data };
      }
      return { success: false, error: res.data?.message || 'Failed to create learner' };
    } catch (err) {
      const forbiddenMessage = extractLearner403Message(err);
      if (forbiddenMessage) {
        return { success: false, error: forbiddenMessage };
      }
      const message = extractApiErrorMessage(err, 'Failed to create learner');
      console.error('❌ createLearner failed:', message, err?.response?.data || err);
      return { success: false, error: message };
    }
  }, [fetchLearnersFromApi]);

  const updateLearner = useCallback(async (id, data) => {
    try {
      const res = await axiosInstance.put(`/learners/${id}`, data);
      if (res.data?.success) {
        setLearners(prev => prev.map(l => l.id === id ? { ...l, ...res.data.data } : l));
        storeRefreshLearners(() => Promise.resolve(
          learners.map(l => l.id === id ? { ...l, ...res.data.data } : l)
        ));
        return { success: true, data: res.data.data };
      }
      return { success: false, error: res.data?.message };
    } catch (err) {
      const forbiddenMessage = extractLearner403Message(err);
      if (forbiddenMessage) {
        return { success: false, error: forbiddenMessage };
      }
      return { success: false, error: extractApiErrorMessage(err, 'Failed to update learner') };
    }
  }, [learners, storeRefreshLearners]);

  const deleteLearner = useCallback(async (id) => {
    try {
      const res = await axiosInstance.delete(`/learners/${id}`);
      if (res.data?.success) {
        setLearners(prev => prev.filter(l => l.id !== id));
        return { success: true };
      }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }, []);

  const bulkDeleteLearners = useCallback(async (ids) => {
    try {
      const res = await axiosInstance.post('/learners/bulk-delete', { ids });
      await fetchLearnersFromApi();
      return { success: true, count: res.data?.count || ids.length };
    } catch (err) {
      // Fallback to individual deletes
      const results = await Promise.all(ids.map(id => deleteLearner(id)));
      await fetchLearnersFromApi();
      const failed = results.filter(r => !r.success);
      return failed.length === 0
        ? { success: true }
        : { success: false, error: `${failed.length} deletions failed` };
    }
  }, [deleteLearner, fetchLearnersFromApi]);

  const promoteLearners = useCallback(async (promotionData) => {
    try {
      const res = await axiosInstance.post('/learners/bulk-promote', promotionData);
      if (res.data?.success) {
        cacheDelPrefix('learners:');
        await fetchLearnersFromApi();
        return { success: true, message: res.data.message, data: res.data.data };
      }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: err.response?.data?.message || err.message, blockers: err.response?.data?.blockers || [] };
    }
  }, [fetchLearnersFromApi]);

  const transferOutLearner = useCallback(async (transferData) => {
    try {
      const res = await axiosInstance.post('/learners/transfer-out', transferData);
      if (res.data?.success) {
        await fetchLearnersFromApi();
        return { success: true };
      }
      return { success: false, error: res.data?.message || 'Failed to process transfer out' };
    } catch (err) {
      return { success: false, error: extractApiErrorMessage(err, 'Failed to process transfer out') };
    }
  }, [fetchLearnersFromApi]);

  // ── Teacher mutation helpers ───────────────────────────────────────────────
  const createTeacher = useCallback(async (data) => {
    try {
      const res = await axiosInstance.post('/auth/register', { ...data, role: 'TEACHER' });
      if (res.data?.success) {
        await fetchTeachersFromApi();
        refreshBus.emit('teachers');
        return { success: true, data: res.data.user };
      }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: extractApiErrorMessage(err, 'Failed to create tutor') };
    }
  }, [fetchTeachersFromApi]);

  const updateTeacher = useCallback(async (id, data) => {
    try {
      const res = await axiosInstance.put(`/users/${id}`, data);
      if (res.data?.success) {
        await fetchTeachersFromApi();
        refreshBus.emit('teachers');
        return { success: true, data: res.data.data };
      }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: extractApiErrorMessage(err, 'Failed to update tutor') };
    }
  }, [fetchTeachersFromApi]);

  const deleteTeacher = useCallback(async (id) => {
    try {
      const res = await axiosInstance.delete(`/users/${id}`);
      if (res.data?.success) { await fetchTeachersFromApi(); return { success: true }; }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: extractApiErrorMessage(err, 'Failed to delete tutor') };
    }
  }, [fetchTeachersFromApi]);

  const archiveTeacher = useCallback(async (id) => {
    try {
      const result = await userAPI.archive(id);
      if (result?.success) { await fetchTeachersFromApi(); return { success: true }; }
      return { success: false, error: result?.message };
    } catch (err) {
      return { success: false, error: extractApiErrorMessage(err, 'Failed to archive tutor') };
    }
  }, [fetchTeachersFromApi]);

  // ── Parent mutation helpers ───────────────────────────────────────────────
  const createParent = useCallback(async (data) => {
    try {
      const res = await axiosInstance.post('/auth/register', { ...data, role: 'PARENT' });
      if (res.data?.success) { await fetchParentsFromApi(); return { success: true }; }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: extractApiErrorMessage(err, 'Failed to create parent') };
    }
  }, [fetchParentsFromApi]);

  const updateParent = useCallback(async (id, data) => {
    try {
      const res = await axiosInstance.put(`/users/${id}`, data);
      if (res.data?.success) { await fetchParentsFromApi(); return { success: true }; }
      return { success: false, error: res.data?.message };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }, [fetchParentsFromApi]);

  const archiveParent = useCallback(async (id) => {
    try {
      const result = await userAPI.archive(id);
      if (result?.success) { await fetchParentsFromApi(); return { success: true }; }
      return { success: false, error: result?.message };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }, [fetchParentsFromApi]);

  // ── Save teacher (create or update) ──────────────────────────────────────
  const handleSaveTeacher = async (tForm) => {
    const result = editingTeacher
      ? await updateTeacher(editingTeacher.id, tForm)
      : await createTeacher(tForm);
    if (result.success) {
      notify.showSuccess(`Tutor ${editingTeacher ? 'updated' : 'added'} successfully!`);
      setCurrentPage('teachers-list');
      setEditingTeacher(null);
    } else {
      notify.showError(`Error: ${result.error}`);
    }
  };

  const handleDeleteTeacher = (teacherId) => {
    setConfirmAction(() => async () => {
      const canHardDelete = ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'].includes(user?.role);
      const result = canHardDelete
        ? await deleteTeacher(teacherId)
        : await archiveTeacher(teacherId);
      if (result.success) notify.showSuccess('Operation successful');
      else notify.showError(result.error || 'Operation failed');
      setShowConfirmDialog(false);
    });
    setShowConfirmDialog(true);
  };

  const handleSaveParent = async (pData) => {
    const result = editingParent
      ? await updateParent(editingParent.id, pData)
      : await createParent(pData);
    if (result.success) {
      notify.showSuccess(`Parent ${editingParent ? 'updated' : 'added'} successfully!`);
      setShowParentModal(false);
      setEditingParent(null);
      refreshBus.emit('parents');
    } else {
      notify.showError(`Error: ${result.error}`);
    }
  };

  // ── Learner actions (mark-exited, transfer-out, etc.) ─────────────────────
  const learnerActionData = useLearnerActions({
    learners,
    updateLearner,
    createLearner,
    deleteLearner,
    bulkDeleteLearners,
    promoteLearners,
    transferOutLearner,
    showSuccess: notify.showSuccess,
    showError:   notify.showError,
    setEditingLearner,
    setCurrentPage,
    setShowConfirmDialog,
    setConfirmAction,
    fetchLearners: fetchLearnersFromApi,
  });

  // ── Logout ────────────────────────────────────────────────────────────────
  const handleLogout = () => {
    setConfirmAction(() => () => {
      setShowConfirmDialog(false);
      clearAllSchoolData();
      onLogout();
    });
    setShowConfirmDialog(true);
  };

  // ── Bundle handlers for the router ───────────────────────────────────────
  const handlers = {
    handleNavigate,
    setCurrentPage,
    setEditingLearner,
    setEditingTeacher,
    setBrandingSettings,
    handleAddLearner: () => {
      localStorage.removeItem('admission-form-draft');
      setEditingLearner(null);
      setCurrentPage('learners-admissions');
    },
    ...learnerActionData,
    handleEditLearner: (learner) => { setEditingLearner(learner); setCurrentPage('learners-admissions'); },
    handleMarkAsExited: learnerActionData.handleMarkAsExited,
    handleViewLearner: (learner) => handleNavigate('learner-profile', { learner }),
    handleArchiveParent: (pid) => {
      setConfirmAction(() => async () => { await archiveParent(pid); setShowConfirmDialog(false); });
      setShowConfirmDialog(true);
    },
    fetchLearners:  fetchLearnersFromApi,
    fetchTeachers:  fetchTeachersFromApi,
    fetchParents:   fetchParentsFromApi,
    handleAddTeacher:  () => { setEditingTeacher(null); setCurrentPage('add-teacher'); },
    handleEditTeacher: (t) => { setEditingTeacher(t); setCurrentPage('add-teacher'); },
    handleViewTeacher: (t) => handleNavigate('teacher-profile', { teacher: t }),
    handleAddParent:   () => { setEditingParent(null); setShowParentModal(true); },
    handleEditParent:  (p) => { setEditingParent(p); setShowParentModal(true); },
    handleViewParent:  (p) => handleNavigate('parent-profile', { parent: p }),
    handleDeleteLearner: (id) => {
      setConfirmAction(() => async () => {
        await deleteLearner(id);
        setShowConfirmDialog(false);
      });
      setShowConfirmDialog(true);
    },
    handleBulkDeleteLearners: bulkDeleteLearners,
    handleSaveLearner: async (data, options = {}) => {
      const { targetLearnerId, payload, missingEditId } = resolveLearnerSaveIntent(data, options, editingLearner);
      if (missingEditId) {
        const error = 'Cannot update student because the learner ID is missing. Please return to the student list and open Edit again.';
        notify.showError(error);
        return { success: false, error };
      }
      const result = targetLearnerId
        ? await updateLearner(targetLearnerId, payload)
        : await createLearner(payload);
      if (result.success) {
        notify.showSuccess(`Learner ${targetLearnerId ? 'updated' : 'added'} successfully!`);
        if (targetLearnerId) {
          setEditingLearner(result.data || { ...editingLearner, ...payload, id: targetLearnerId });
        }
        // NOTE: For new admissions we do NOT navigate here — AdmissionsPage needs
        // to complete any post-save work (e.g. transport assignment) before the
        // component unmounts. AdmissionsPage calls onCancel / navigates itself
        // after finishing its post-save logic.
      } else {
        notify.showError(result.error || 'Failed to save learner');
      }
      return result;
    },
    handlePromoteLearners: promoteLearners,
    handleTransferOut: learnerActionData.handleTransferOut,
    handleSaveTeacher,
    handleDeleteTeacher,
    handleSaveParent,
    onLogout: handleLogout,
    ...notify,
  };

  // ── Git notification dialog (SUPER_ADMIN / ADMIN only) ────────────────────
  const [gitDialogOpen, setGitDialogOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  useEffect(() => {
    setHelpOpen(false);
    setOnboardingOpen(false);
  }, [currentPage]);

  // ── Layout ────────────────────────────────────────────────────────────────
  if (isMobile) {
    // Parent pages use the dedicated full-width Inbox and Assistant action row.
    if (parentPortal) {
      return (
        <>
          <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[var(--app-page-bg)]">
            <div
              className="min-h-0 flex-1 overflow-y-auto"
              style={{ paddingBottom: 'calc(4.25rem + env(safe-area-inset-bottom, 0px))' }}
            >
              <ErrorBoundary>
                <PageRouter
                  currentPage={currentPage}
                  pageParams={pageParams}
                  user={accessUser}
                  learners={learners}
                  teachers={teachers}
                  parents={parents}
                  pagination={pagination}
                  teacherPagination={teacherPagination}
                  parentPagination={parentPagination}
                  learnersLoading={learnersLoading}
                  brandingSettings={brandingSettings}
                  editingLearner={editingLearner}
                  editingTeacher={editingTeacher}
                  handlers={handlers}
                />
              </ErrorBoundary>
            </div>
            <ParentCommunicationActions onNavigate={handleNavigate} />
            <ModuleHelpAssistant currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} open={helpOpen} onOpenChange={setHelpOpen} />
            <AIAssistant currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} showLauncher={false} panelBottom="calc(4.5rem + env(safe-area-inset-bottom, 0px))" />
            <RoleOnboarding currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} open={onboardingOpen} onOpenChange={setOnboardingOpen} progress={setupProgress} />
          </div>
          <GlobalModals
            showConfirmDialog={showConfirmDialog} setShowConfirmDialog={setShowConfirmDialog}
            confirmAction={confirmAction}
            showParentModal={showParentModal} setShowParentModal={setShowParentModal}
            editingParent={editingParent} handleSaveParent={handleSaveParent}
            {...notify}
          />
        </>
      );
    }

    return (
      <MobileAppShell
        user={accessUser}
        brandingSettings={brandingSettings}
        onLogout={handleLogout}
        onNavigate={handleNavigate}
        currentPage={currentPage}
        setBrandingSettings={setBrandingSettings}
      >
        <ErrorBoundary>
          <PageRouter
            currentPage={currentPage}
            pageParams={pageParams}
            user={accessUser}
            learners={learners}
            teachers={teachers}
            parents={parents}
            pagination={pagination}
            teacherPagination={teacherPagination}
            parentPagination={parentPagination}
            learnersLoading={learnersLoading}
            brandingSettings={brandingSettings}
            editingLearner={editingLearner}
            editingTeacher={editingTeacher}
            handlers={handlers}
          />
        </ErrorBoundary>
        <GlobalModals
          showConfirmDialog={showConfirmDialog} setShowConfirmDialog={setShowConfirmDialog}
          confirmAction={confirmAction}
          showParentModal={showParentModal} setShowParentModal={setShowParentModal}
          editingParent={editingParent} handleSaveParent={handleSaveParent}
          {...notify}
        />
        <ModuleHelpAssistant currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} open={helpOpen} onOpenChange={setHelpOpen} />
        <AIAssistant currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} />
        <RoleOnboarding currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} open={onboardingOpen} onOpenChange={setOnboardingOpen} progress={setupProgress} />
      </MobileAppShell>
    );
  }

  const isInboxPage = ['parent-portal-messages', 'parent-portal-communication', 'comm-messages', 'comm-notices', 'comm-history', 'comm-broadcasts']
    .includes(currentPage?.split('?')[0]);
  const contentClassName = isInboxPage
    ? 'app-layout-content app-layout-content--edge-to-edge'
    : user?.role === 'ACCOUNTANT' && currentPage === 'finance-dashboard'
    ? 'min-h-full'
    : 'app-layout-content';

  return (
    <div className="flex h-screen bg-[var(--app-page-bg)] overflow-hidden font-inter border-t-2 border-[var(--brand-teal)]">
      {/* Rotating compass dial — fixed bottom-right watermark, mirrors mobile experience */}
      <RotatingCompassDial
        size={480}
        bottom="-160px"
        right="-160px"
        opacity={0.055}
        color="#041635"
        duration="28s"
        style={{ position: 'fixed', zIndex: 0 }}
      />

      {/* Compact impersonation status bar fixed at the bottom of the viewport. */}
      {isImpersonating && impersonatedUser && (
        <ImpersonationBanner
          impersonatedUser={impersonatedUser}
          onExit={stopImpersonation}
          isExiting={impersonationLoading}
        />
      )}
      <CommandPalette onNavigate={handleNavigate} />
      <Sidebar
        user={accessUser}
        brandingSettings={brandingSettings}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        currentPage={currentPage}
        onNavigate={handleNavigate}
        onOpenGitDialog={() => setGitDialogOpen(true)}
      />
      <div className="flex-1 flex min-h-0 flex-col min-w-0 overflow-hidden relative">
        {!(user?.role === 'ACCOUNTANT' && currentPage === 'finance-dashboard') && (
          <>
            <Header
              user={accessUser}
              onLogout={handleLogout}
              onNavigate={handleNavigate}
              brandingSettings={brandingSettings}
              showOnboarding={hasOnboardingGuide}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onboardingProgress={setupProgress}
              showHelp={hasModuleHelp}
              onOpenHelp={() => setHelpOpen(true)}
            />
            <HorizontalSubmenu currentPage={currentPage} pageParams={pageParams} onNavigate={handleNavigate} />
          </>
        )}
        <main
          ref={mainContentRef}
          className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-[var(--app-page-bg)] ${isImpersonating ? 'pb-16' : ''}`}
        >
          <div className={contentClassName}>
            <ErrorBoundary>
              <PageRouter
                currentPage={currentPage}
                pageParams={pageParams}
                user={accessUser}
                learners={learners}
                teachers={teachers}
                parents={parents}
                pagination={pagination}
                teacherPagination={teacherPagination}
                parentPagination={parentPagination}
                learnersLoading={learnersLoading}
                brandingSettings={brandingSettings}
                editingLearner={editingLearner}
                editingTeacher={editingTeacher}
                handlers={handlers}
              />
            </ErrorBoundary>
          </div>
        </main>
        <GlobalModals
          showConfirmDialog={showConfirmDialog} setShowConfirmDialog={setShowConfirmDialog}
          confirmAction={confirmAction}
          showParentModal={showParentModal} setShowParentModal={setShowParentModal}
          editingParent={editingParent} handleSaveParent={handleSaveParent}
          {...notify}
        />
        <ModuleHelpAssistant currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} open={helpOpen} onOpenChange={setHelpOpen} />
        <AIAssistant currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} />
        <RoleOnboarding currentPage={currentPage} user={accessUser} onNavigate={handleNavigate} open={onboardingOpen} onOpenChange={setOnboardingOpen} progress={setupProgress} />
      </div>

      {/* Git Update Popup — shows automatically on login/refresh for any
          UserNotification where showAsPopup:true and isRead:false.
          markAsRead() persists the dismiss to DB so it never reappears. */}
      <GitPopupAlert />

      {/* App-level clock-in toast — visible to admins/head teachers on any
          page so they don't miss a clock-in while browsing other modules. */}
      <AppLevelClockInToast user={user} />

      {/* Git Notification Compose Dialog — opened via Sidebar button
          (only rendered for SUPER_ADMIN / ADMIN). */}
      {['SUPER_ADMIN', 'ADMIN'].includes(user?.role) && (
        <GitNotificationDialog
          open={gitDialogOpen}
          onClose={() => setGitDialogOpen(false)}
        />
      )}
    </div>
  );
}
