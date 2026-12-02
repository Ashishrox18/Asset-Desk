import { useCallback, useEffect, useState } from 'react';
import { api, DeviceQueryParams } from './api/client';
import { Layout } from './components/Layout';
import { DeviceDetailDrawer } from './components/DeviceDetailDrawer';
import { ToastMessage, ToastStack } from './components/Toast';
import { OverviewPage } from './pages/OverviewPage';
import { DevicesPage } from './pages/DevicesPage';
import { DataQualityPage } from './pages/DataQualityPage';
import { CopilotPage } from './pages/CopilotPage';
import { WarrantyPage } from './pages/WarrantyPage';
import { SettingsAuditPage } from './pages/SettingsAuditPage';
import type {
  CopilotContext,
  DashboardSummary,
  Device,
  DeviceFilterOptions,
  HealthInfo,
  NavSection,
  PaginationMeta,
} from './types/asset';

const INITIAL_FILTERS: DeviceQueryParams = {
  search: '',
  country: undefined,
  status: undefined,
  device_type: undefined,
  warranty_state: undefined,
  has_open_issues: undefined,
  sort_by: 'asset_tag',
  sort_order: 'asc',
  page: 1,
  page_size: 20,
};

export function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [deviceQuery, setDeviceQuery] = useState<DeviceQueryParams>(INITIAL_FILTERS);
  const [devices, setDevices] = useState<Device[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    page_size: 20,
    total_items: 0,
    total_pages: 1,
  });
  const [filterOptions, setFilterOptions] = useState<DeviceFilterOptions>({
    countries: [],
    statuses: [],
    device_types: [],
  });
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState<string | null>(null);

  const [selectedAssetTag, setSelectedAssetTag] = useState<string | null>(null);
  const [copilotContext, setCopilotContext] = useState<CopilotContext | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadOverviewAndMeta = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const [hRes, sRes, fRes] = await Promise.all([
        api.getHealth(),
        api.getDashboardSummary(),
        api.getFilterOptions(),
      ]);
      setHealth(hRes);
      setSummary(sRes);
      setFilterOptions(fRes);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Unable to reach Asset Desk backend.');
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const loadDevices = useCallback(async (q: DeviceQueryParams) => {
    setDevicesLoading(true);
    setDevicesError(null);
    try {
      const res = await api.getDevices(q);
      setDevices(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setDevicesError(err instanceof Error ? err.message : 'Failed to fetch devices.');
    } finally {
      setDevicesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverviewAndMeta();
  }, [loadOverviewAndMeta]);

  useEffect(() => {
    if (section === 'devices') {
      loadDevices(deviceQuery);
    }
  }, [section, deviceQuery, loadDevices]);

  const handleGlobalSearchSubmit = (q: string) => {
    setDeviceQuery((prev) => ({ ...prev, search: q, page: 1 }));
    setSection('devices');
  };

  const handleDashboardDrilldown = (filter: {
    status?: string;
    warranty_state?: 'expired' | 'expiring_soon';
    has_open_issues?: boolean;
  }) => {
    setDeviceQuery({ ...INITIAL_FILTERS, ...filter });
    setSection('devices');
  };

  const refreshAllData = () => {
    loadOverviewAndMeta();
    if (section === 'devices') {
      loadDevices(deviceQuery);
    }
  };

  const openIssuesCount = summary?.open_issues_count ?? 0;
  const warrantyRiskCount =
    (summary?.warranty_expired_count ?? 0) + (summary?.warranty_expiring_90d_count ?? 0);

  return (
    <>
      <Layout
        activeSection={section}
        onNavigate={setSection}
        openIssuesCount={openIssuesCount}
        warrantyRiskCount={warrantyRiskCount}
        health={health}
        globalSearch={deviceQuery.search || ''}
        onGlobalSearchSubmit={handleGlobalSearchSubmit}
      >
        {section === 'overview' && (
          <OverviewPage
            summary={summary}
            loading={summaryLoading}
            error={summaryError}
            onRetry={loadOverviewAndMeta}
            onNavigate={setSection}
            onOpenDevice={setSelectedAssetTag}
            onFilterDevices={handleDashboardDrilldown}
          />
        )}

        {section === 'devices' && (
          <DevicesPage
            devices={devices}
            pagination={pagination}
            filterOptions={filterOptions}
            query={deviceQuery}
            loading={devicesLoading}
            error={devicesError}
            onQueryChange={(next) => setDeviceQuery((prev) => ({ ...prev, ...next }))}
            onClearFilters={() => setDeviceQuery(INITIAL_FILTERS)}
            onRetry={() => loadDevices(deviceQuery)}
            onSelectDevice={setSelectedAssetTag}
          />
        )}

        {section === 'data-quality' && (
          <DataQualityPage
            onOpenDevice={setSelectedAssetTag}
            onDataUpdated={refreshAllData}
            onNotify={pushToast}
          />
        )}

        {section === 'copilot' && (
          <CopilotPage
            context={copilotContext}
            onClearContext={() => setCopilotContext(null)}
            onOpenDevice={setSelectedAssetTag}
            onNavigate={setSection}
            onDataUpdated={refreshAllData}
            onNotify={pushToast}
          />
        )}

        {section === 'warranty' && <WarrantyPage onOpenDevice={setSelectedAssetTag} />}

        {section === 'settings' && (
          <SettingsAuditPage health={health} onOpenDevice={setSelectedAssetTag} />
        )}
      </Layout>

      <DeviceDetailDrawer
        assetTag={selectedAssetTag}
        onClose={() => setSelectedAssetTag(null)}
        onDeviceChanged={refreshAllData}
        onAskCopilot={(tag) => {
          setCopilotContext({ active_section: 'devices', selected_asset_tag: tag });
          setSelectedAssetTag(null);
          setSection('copilot');
        }}
        onNotify={pushToast}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}

export default App;
