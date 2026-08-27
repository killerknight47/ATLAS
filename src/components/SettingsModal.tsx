import React, { useState, useEffect } from 'react';
import {
  X,
  RefreshCw,
  Eye,
  EyeOff,
  ShieldCheck,
  Trash2,
  SlidersHorizontal,
  User as UserIcon,
  Cloud,
  CheckCircle2,
  LogOut,
  Database,
  KeyRound,
  ExternalLink,
} from 'lucide-react';
import { FirebaseDataService, UserProfile } from '../lib/firebaseDataService';
import { auth, logoutUser, authenticatedFetch } from '../lib/firebase';
import { User } from 'firebase/auth';
import { CustomOpenAIProvider } from '../moe/types';

export interface BYOKKeys {
  geminiKey: string;
  groqKey: string;
  openRouterKey: string;
  openAIKey: string;
  cloudflareKey: string;
  cloudflareAccountId: string;
  /** Extendable OpenAI-compatible providers added by the user. */
  customOpenAIProviders: CustomOpenAIProvider[];
}

const EMPTY_BYOK_KEYS: BYOKKeys = {
  geminiKey: '',
  groqKey: '',
  openRouterKey: '',
  openAIKey: '',
  cloudflareKey: '',
  cloudflareAccountId: '',
  customOpenAIProviders: [],
};

interface ProviderKeyField {
  id: string;
  label: string;
  role: string;
  key: keyof BYOKKeys;
  placeholder: string;
  extraKey?: keyof BYOKKeys;
  extraPlaceholder?: string;
  helpUrl?: string;
}

const PROVIDER_KEY_FIELDS: ProviderKeyField[] = [
  { id: 'gemini', label: 'Google Gemini', role: 'Default & Zenith', key: 'geminiKey', placeholder: 'AIzaSy... (leave blank for environment default)', helpUrl: 'https://aistudio.google.com/apikey' },
  { id: 'groq', label: 'Groq Cloud', role: 'Low-Latency Specialist', key: 'groqKey', placeholder: 'gsk_...', helpUrl: 'https://console.groq.com/keys' },
  { id: 'openrouter', label: 'OpenRouter', role: 'Critique & Synthesis', key: 'openRouterKey', placeholder: 'sk-or-v1-...', helpUrl: 'https://openrouter.ai/settings/keys' },
  { id: 'openai', label: 'OpenAI API', role: 'OpenAI-compatible · Reasoning Specialist', key: 'openAIKey', placeholder: 'sk-...', helpUrl: 'https://platform.openai.com/api-keys' },
  { id: 'cloudflare', label: 'Cloudflare Workers AI', role: 'OpenAI-compatible', key: 'cloudflareKey', placeholder: 'Cloudflare API token...', extraKey: 'cloudflareAccountId', extraPlaceholder: 'Cloudflare Account ID', helpUrl: 'https://dash.cloudflare.com/profile/api-tokens' },
];

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onKeysUpdated: (keys: BYOKKeys) => void;
  currentUser?: User | null;
  /** Which tab to show when the modal opens (e.g. from onboarding CTAs). */
  initialTab?: 'account' | 'keys';
}

const STORAGE_KEY = 'ATLAS_BYOK_KEYS';
const CHAT_STORAGE_KEY = 'ATLAS_CHAT_HISTORY';

export function SettingsModal({ isOpen, onClose, onKeysUpdated, currentUser, initialTab }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<'account' | 'keys'>(initialTab || 'account');

  const [keys, setKeys] = useState<BYOKKeys>({ ...EMPTY_BYOK_KEYS });

  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});

  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<any[] | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // User Profile & Backup info
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [cloudChatCount, setCloudChatCount] = useState<number | null>(null);
  const [cloudKeysSynced, setCloudKeysSynced] = useState<boolean>(false);
  const [syncingBackup, setSyncingBackup] = useState(false);

  const activeUser = currentUser || auth.currentUser;

  // Load from Firebase / localStorage on mount or open
  useEffect(() => {
    async function loadData() {
      const user = activeUser;
      if (user) {
        try {
          const profile = await FirebaseDataService.getUserProfile(user.uid);
          setUserProfile(profile);

          const chat = await FirebaseDataService.getChatHistory(user.uid);
          setCloudChatCount(Array.isArray(chat) ? chat.length : 0);

          const cloudKeys = await FirebaseDataService.getByokKeys(user.uid);
          if (cloudKeys) {
            setKeys((prev) => ({ ...prev, ...cloudKeys }));
            setCloudKeysSynced(true);
          } else {
            setCloudKeysSynced(false);
          }
        } catch (e) {
          console.warn('Failed to load user profile or backup details from Firebase:', e);
        }
      }

      // Fallback to localStorage for keys
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          setKeys((prev) => ({ ...prev, ...parsed }));
        }
      } catch (e) {
        console.error('Failed to load BYOK keys from storage:', e);
      }
    }

    if (isOpen) {
      if (initialTab) setActiveTab(initialTab);
      loadData();
    }
  }, [isOpen, activeUser, initialTab]);

  if (!isOpen) return null;

  const handleManualBackupSync = async () => {
    if (!activeUser) return;
    setSyncingBackup(true);
    setStatusMessage(null);
    try {
      // 1. Sync local chat history if available
      const localChat = localStorage.getItem(CHAT_STORAGE_KEY);
      if (localChat) {
        const parsedChat = JSON.parse(localChat);
        await FirebaseDataService.saveChatHistory(activeUser.uid, parsedChat);
        setCloudChatCount(parsedChat.length);
      }

      // 2. Sync keys
      await FirebaseDataService.saveByokKeys(activeUser.uid, keys);
      setCloudKeysSynced(true);

      // 3. Update last active profile
      const updatedProfile = await FirebaseDataService.initUserProfile(activeUser.uid, activeUser.email);
      setUserProfile(updatedProfile);

      setStatusMessage('Cloud backup synchronized successfully.');
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err: any) {
      console.error('Backup synchronization failed:', err);
      setStatusMessage('Backup sync failed: ' + (err.message || 'Unknown error'));
    } finally {
      setSyncingBackup(false);
    }
  };

  const handleSave = async (customKeys?: BYOKKeys) => {
    const targetKeys = customKeys || keys;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(targetKeys));
      onKeysUpdated(targetKeys);

      // If user is authenticated, save securely to their scoped Firestore document
      if (activeUser) {
        await FirebaseDataService.saveByokKeys(activeUser.uid, targetKeys);
        setCloudKeysSynced(true);
      }

      // Also register into backend pool memory
      await authenticatedFetch('/api/moe/providers/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetKeys),
      });

      setStatusMessage('Settings and API keys saved successfully.');
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (e) {
      console.error('Failed to persist keys:', e);
      setStatusMessage('Failed to persist keys to storage.');
    }
  };

  const handleClear = async () => {
    const emptyKeys: BYOKKeys = { ...EMPTY_BYOK_KEYS };
    setKeys(emptyKeys);
    localStorage.removeItem(STORAGE_KEY);

    if (activeUser) {
      try {
        await FirebaseDataService.deleteUserData(activeUser.uid, 'byok_keys');
        setCloudKeysSynced(false);
      } catch (e) {
        console.warn('Failed to delete cloud keys:', e);
      }
    }

    onKeysUpdated(emptyKeys);
    setTestResults(null);
    setStatusMessage('All custom BYOK keys cleared.');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleTestConnections = async () => {
    setTesting(true);
    setStatusMessage(null);
    try {
      // 1. Sync keys to provider pool
      await authenticatedFetch('/api/moe/providers/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(keys),
      });

      // 2. Run live health check
      const res = await authenticatedFetch('/api/moe/providers/health', { method: 'POST' });
      const data = await res.json();
      setTestResults(data.results || []);
      setStatusMessage('Provider connectivity verification completed.');
    } catch (err: any) {
      console.error('Health test failed:', err);
      setStatusMessage('Verification request failed. Ensure backend server is reachable.');
    } finally {
      setTesting(false);
    }
  };

  const toggleShow = (id: string) => {
    setShowKeys((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const configuredCount = [
    keys.geminiKey,
    keys.groqKey,
    keys.openRouterKey,
    keys.openAIKey,
    keys.cloudflareKey,
  ].filter(Boolean).length;

  const authProviderName = activeUser?.isAnonymous
    ? 'Anonymous Guest'
    : activeUser?.providerData?.[0]?.providerId === 'google.com'
    ? 'Google Authentication'
    : activeUser?.providerData?.[0]?.providerId === 'password'
    ? 'Email & Password'
    : activeUser?.email
    ? 'Email Verified'
    : 'Authenticated User';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="bg-[#080808] border border-neutral-800 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-neutral-800 flex items-center justify-between bg-black">
          <div className="flex items-center space-x-2.5">
            <SlidersHorizontal className="w-4 h-4 text-white" />
            <div>
              <h2 className="text-xs font-mono uppercase tracking-wider text-white font-semibold">
                Control & Configuration
              </h2>
              <p className="text-[11px] text-neutral-400 font-mono">
                Account, backup synchronization & API keys
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-neutral-800 bg-[#050505] px-5 pt-2 text-xs font-mono">
          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`pb-2 px-3 border-b-2 font-medium flex items-center space-x-2 transition-colors cursor-pointer ${
              activeTab === 'account'
                ? 'border-white text-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-300'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>Account & Backup</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('keys')}
            className={`pb-2 px-3 border-b-2 font-medium flex items-center space-x-2 transition-colors cursor-pointer ${
              activeTab === 'keys'
                ? 'border-white text-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-300'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>API Keys ({configuredCount})</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1 text-xs font-mono">
          {/* ========================================================================= */}
          {/* TAB 1: ACCOUNT & BACKUP DETAILS                                            */}
          {/* ========================================================================= */}
          {activeTab === 'account' && (
            <div className="space-y-4">
              {/* Account Card */}
              <div className="p-3.5 rounded-lg bg-black border border-neutral-800 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-neutral-900">
                  <div className="flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span className="text-xs font-semibold text-white uppercase tracking-wider">
                      Sign-In Status
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-[10px] text-neutral-300">
                    {authProviderName}
                  </span>
                </div>

                <div className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Email:</span>
                    <span className="text-white select-all font-medium">
                      {activeUser?.email || (activeUser?.isAnonymous ? 'Anonymous Guest Session' : 'Not Provided')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Firebase UID:</span>
                    <span className="text-neutral-400 select-all font-mono text-[10px]">
                      {activeUser?.uid || 'Not available'}
                    </span>
                  </div>
                  {userProfile?.createdAt && (
                    <div className="flex justify-between">
                      <span className="text-neutral-500">Created:</span>
                      <span className="text-neutral-400">
                        {new Date(userProfile.createdAt).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {userProfile?.lastSeenAt && (
                    <div className="flex justify-between">
                      <span className="text-neutral-500">Last Synced:</span>
                      <span className="text-neutral-400">
                        {new Date(userProfile.lastSeenAt).toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Cloud Backup & Persistence Details */}
              <div className="p-3.5 rounded-lg bg-black border border-neutral-800 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-neutral-900">
                  <div className="flex items-center space-x-2">
                    <Cloud className="w-4 h-4 text-white" />
                    <span className="text-xs font-semibold text-white uppercase tracking-wider">
                      Cloud Persistence & Backup
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-[10px] text-neutral-300">
                    Firestore Encrypted
                  </span>
                </div>

                <div className="space-y-2 text-[11px]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Database className="w-3.5 h-3.5 text-neutral-500" />
                      <span className="text-neutral-400">Conversational History Backup</span>
                    </div>
                    <span className="text-white font-medium">
                      {cloudChatCount !== null ? `${cloudChatCount} messages in cloud` : 'Checking...'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <KeyRound className="w-3.5 h-3.5 text-neutral-500" />
                      <span className="text-neutral-400">BYOK Provider Keys Backup</span>
                    </div>
                    <span className="text-white font-medium">
                      {cloudKeysSynced ? 'Synced to UID Document' : 'Not configured yet'}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-neutral-900 flex items-center justify-between">
                    <span className="text-[10px] text-neutral-500">
                      Sync occurs automatically on every prompt and key change.
                    </span>
                    <button
                      type="button"
                      disabled={syncingBackup}
                      onClick={handleManualBackupSync}
                      className="px-2.5 py-1 rounded border border-neutral-700 bg-neutral-900 text-white text-[10px] uppercase tracking-wider hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50 flex items-center space-x-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingBackup ? 'animate-spin' : ''}`} />
                      <span>{syncingBackup ? 'Syncing...' : 'Sync Now'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Sign Out Quick Action */}
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    await logoutUser();
                    onClose();
                  }}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded border border-neutral-800 bg-black text-neutral-400 hover:text-white hover:border-neutral-700 transition-colors cursor-pointer text-xs"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out Session</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 2: BYOK PROVIDER KEYS                                                 */}
          {/* ========================================================================= */}
          {activeTab === 'keys' && (
            <div className="space-y-4">
              {/* Security Banner */}
              <div className="p-3 rounded-lg bg-black border border-neutral-800 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-neutral-300 shrink-0 mt-0.5" />
                <p className="text-[11px] text-neutral-400 leading-relaxed">
                  Keys are encrypted in transit and backed up strictly scoped to your authenticated Firebase UID.
                </p>
              </div>

              {/* Provider Inputs */}
              <div className="space-y-3">
                {PROVIDER_KEY_FIELDS.map((field) => (
                  <div key={field.id} className="p-3 rounded-lg bg-black border border-neutral-800 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-white">
                      <span className="font-medium flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${keys[field.key] ? 'bg-emerald-400' : 'bg-neutral-700'}`}
                          title={keys[field.key] ? 'Key configured' : 'No key configured'}
                        />
                        {field.label}
                      </span>
                      <span className="text-[10px] text-neutral-500 flex items-center gap-2">
                        {field.role}
                        {field.helpUrl && (
                          <a
                            href={field.helpUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-neutral-400 hover:text-white transition-colors"
                          >
                            Get key <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <input
                        type={showKeys[field.id] ? 'text' : 'password'}
                        value={keys[field.key] as string}
                        onChange={(e) => setKeys({ ...keys, [field.key]: e.target.value })}
                        placeholder={field.placeholder}
                        className="w-full bg-[#050505] border border-neutral-800 rounded px-2.5 py-1.5 pr-8 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => toggleShow(field.id)}
                        className="absolute right-2 text-neutral-500 hover:text-neutral-300 cursor-pointer"
                      >
                        {showKeys[field.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {field.extraKey && (
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          value={keys[field.extraKey] as string}
                          onChange={(e) => setKeys({ ...keys, [field.extraKey!]: e.target.value })}
                          placeholder={field.extraPlaceholder}
                          className="w-full bg-[#050505] border border-neutral-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
{/* Extendable OpenAI-compatible providers */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs text-white pt-2">
                  <span className="font-medium uppercase tracking-wider text-[10px] text-neutral-400">
                    OpenAI-Compatible Providers (extendable)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setKeys({
                        ...keys,
                        customOpenAIProviders: [
                          ...keys.customOpenAIProviders,
                          { name: '', baseUrl: '', defaultModel: '', apiKey: '', allowedTiers: ['free', 'pro', 'enterprise'] },
                        ],
                      })
                    }
                    className="text-neutral-400 hover:text-white transition-colors text-[11px]"
                  >
                    + Add provider
                  </button>
                </div>
                <p className="text-[10px] text-neutral-500 leading-relaxed">
                  Drop in any OpenAI-compatible endpoint (base URL + API key + model). It joins the ranked provider pool
                  and failover cascade automatically. Removed providers stay in the pool for the current request only
                  when supplied via the API.
                </p>
                {keys.customOpenAIProviders.map((provider, idx) => (
                  <div key={idx} className="p-3 rounded-lg bg-black border border-neutral-800 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-white">
                      <span className="font-medium">{provider.name || `Custom provider ${idx + 1}`}</span>
                      <button
                        type="button"
                        onClick={() => setKeys({
                          ...keys,
                          customOpenAIProviders: keys.customOpenAIProviders.filter((_, i) => i !== idx),
                        })}
                        className="text-neutral-500 hover:text-red-400 transition-colors text-[11px] cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      type="text"
                      value={provider.name}
                      onChange={(e) => {
                        const next = [...keys.customOpenAIProviders];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setKeys({ ...keys, customOpenAIProviders: next });
                      }}
                      placeholder="Provider name"
                      className="w-full bg-[#050505] border border-neutral-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono"
                    />
                    <input
                      type="text"
                      value={provider.baseUrl}
                      onChange={(e) => {
                        const next = [...keys.customOpenAIProviders];
                        next[idx] = { ...next[idx], baseUrl: e.target.value };
                        setKeys({ ...keys, customOpenAIProviders: next });
                      }}
                      placeholder="Base URL, e.g. https://api.example.com/v1"
                      className="w-full bg-[#050505] border border-neutral-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono"
                    />
                    <input
                      type="text"
                      value={provider.defaultModel}
                      onChange={(e) => {
                        const next = [...keys.customOpenAIProviders];
                        next[idx] = { ...next[idx], defaultModel: e.target.value };
                        setKeys({ ...keys, customOpenAIProviders: next });
                      }}
                      placeholder="Default model, e.g. llama-3.3-70b"
                      className="w-full bg-[#050505] border border-neutral-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono"
                    />
                    <input
                      type="password"
                      value={provider.apiKey || ''}
                      onChange={(e) => {
                        const next = [...keys.customOpenAIProviders];
                        next[idx] = { ...next[idx], apiKey: e.target.value };
                        setKeys({ ...keys, customOpenAIProviders: next });
                      }}
                      placeholder="API key"
                      className="w-full bg-[#050505] border border-neutral-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-white font-mono"
                    />
                  </div>
                ))}
              </div>

              {/* Test Results Display */}
              {testResults && (
                <div className="space-y-2 pt-2 border-t border-neutral-800">
                  <span className="text-[10px] uppercase tracking-wider text-neutral-400 block font-semibold">
                    Connectivity Test Results
                  </span>
                  <div className="space-y-1.5">
                    {testResults.map((res: any) => (
                      <div
                        key={res.providerId}
                        className="flex items-center justify-between px-3 py-1.5 rounded bg-black border border-neutral-800 text-[11px]"
                      >
                        <span className="text-white">{res.name}</span>
                        <div className="flex items-center space-x-2">
                          <span className="text-neutral-400">{res.latencyMs}ms</span>
                          <span className="text-white font-medium uppercase text-[10px]">
                            [{res.healthState}]
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Status Message */}
          {statusMessage && (
            <div className="p-2.5 rounded bg-neutral-900 border border-neutral-700 text-neutral-300 text-[11px]">
              {statusMessage}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-neutral-800 bg-black flex items-center justify-between">
          {activeTab === 'keys' ? (
            <>
              <button
                type="button"
                onClick={handleClear}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded text-neutral-400 hover:text-white hover:bg-neutral-900 text-xs transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTestConnections}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded border border-neutral-700 text-neutral-300 hover:text-white hover:border-neutral-500 text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                  <span>{testing ? 'Testing...' : 'Verify'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleSave();
                    onClose();
                  }}
                  className="px-4 py-1.5 rounded bg-white text-black font-semibold text-xs uppercase tracking-wider hover:bg-neutral-200 transition-colors cursor-pointer"
                >
                  Save & Apply
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-[10px] text-neutral-500 font-mono">
                Atlas Storage Engine: Active
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded bg-white text-black font-semibold text-xs uppercase tracking-wider hover:bg-neutral-200 transition-colors cursor-pointer"
              >
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
