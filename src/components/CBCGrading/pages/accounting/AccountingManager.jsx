import React, { useState, useEffect } from 'react';
import {
    BarChart3,
    CreditCard,
    ArrowUpRight,
    ArrowDownLeft,
    Plus,
    FileText,
    History,
    TrendingUp,
    AlertCircle
} from 'lucide-react';
import { accountingAPI } from '../../../../services/api';
import { MetricCard } from '../../../../design-system/components';

const AccountingManager = ({ user }) => {
    const [stats, setStats] = useState({
        cashOnHand: 0,
        accountsReceivable: 0,
        accountsPayable: 0,
        feesCollected: 0,
        netProfit: 0
    });
    const [recentEntries, setRecentEntries] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchDashboardData = async () => {
            setLoading(true);

            try {
                const response = await accountingAPI.getDashboardStats();
                const payload = response?.data ?? response;

                if (response && response.success === false) {
                    console.error('Accounting dashboard API returned an error:', response.message);
                    return;
                }

                setStats({
                    cashOnHand: payload?.cashOnHand ?? payload?.cashActual ?? 0,
                    accountsReceivable: payload?.accountsReceivable ?? 0,
                    accountsPayable: payload?.accountsPayable ?? 0,
                    feesCollected: payload?.feesCollected ?? 0,
                    netProfit: payload?.netProfit ?? 0
                });
                setRecentEntries(payload?.recentEntries ?? []);
            } catch (error) {
                console.error('Error fetching accounting data:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchDashboardData();
    }, []);

    const formatCurrency = (amount) => {
        return new Intl.NumberFormat('en-KE', {
            style: 'currency',
            currency: 'KES',
        }).format(amount);
    };

    /** Whole-shilling figure for the KPI blocks — cents are noise at this size. */
    const formatKpi = (amount) => {
        return new Intl.NumberFormat('en-KE', {
            style: 'currency',
            currency: 'KES',
            maximumFractionDigits: 0
        }).format(amount ?? 0);
    };

    if (loading) {
        return (
            <div className="p-6">
                <div className="rounded-[4px] border border-gray-100 bg-white p-6">
                    <p className="text-body-sm text-gray-500">Loading accounting dashboard...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="p-6 space-y-6 animate-in fade-in duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-gray-800 tracking-tight text-heading font-semibold">Accounting Dashboard</h1>
                    <p className="text-body-sm text-gray-500">Real-time financial overview and ledger management</p>
                </div>
                <div className="flex gap-3">
                    <button className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 text-gray-700 rounded-[4px] hover:bg-gray-50 transition-all text-body-sm font-semibold">
                        <FileText size={18} className="text-gray-400" />
                        Reports
                    </button>
                    <button className="flex items-center gap-2 px-4 py-2 bg-brand-purple text-white rounded-[4px] hover:bg-brand-purple/90 transition-all text-body-sm font-semibold">
                        <Plus size={18} />
                        Journal Entry
                    </button>
                </div>
            </div>

            {/* Stats Cards — solid KPI blocks, matching the platform palette.
                Five tiles across a 3-column grid: the last two span the row so
                they fill it evenly instead of orphaning on a line of their own.
                Five money figures will not fit legibly in five narrow columns. */}
            <div className="grid grid-cols-2 gap-3.5 sm:gap-4 md:grid-cols-3">
                <MetricCard
                    tone="navy"
                    label="Cash on Hand"
                    figureSize="title"
          value={formatKpi(stats.cashOnHand)}
                    sub="Available liquidity"
                    icon={<CreditCard size={18} strokeWidth={2.2} />}
                />
                <MetricCard
                    tone="teal"
                    label="Accounts Receivable"
                    figureSize="title"
          value={formatKpi(stats.accountsReceivable)}
                    sub="8 pending invoices"
                    icon={<ArrowUpRight size={18} strokeWidth={2.2} />}
                />
                <MetricCard
                    tone="forest"
                    label="Fees Collected"
                    figureSize="title"
          value={formatKpi(stats.feesCollected)}
                    sub="Total fee payments"
                    icon={<BarChart3 size={18} strokeWidth={2.2} />}
                />
                <MetricCard
                    tone="crimson"
                    label="Accounts Payable"
                    figureSize="title"
          value={formatKpi(stats.accountsPayable)}
                    sub="Due within 7 days"
                    icon={<ArrowDownLeft size={18} strokeWidth={2.2} />}
                    className="md:col-span-1"
                />
                <MetricCard
                    tone="amber"
                    label="Net Profit (Period)"
                    figureSize="title"
          value={formatKpi(stats.netProfit)}
                    sub="+5.4% year on year"
                    icon={<TrendingUp size={18} strokeWidth={2.2} />}
                    className="md:col-span-2 xl:col-span-1"
                />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Recent Activity */}
                <div className="lg:col-span-2 bg-white rounded-[4px] border border-gray-100 overflow-hidden">
                    <div className="px-6 py-4 border-b border-gray-50 flex items-center justify-between">
                        <h2 className="text-body-lg font-semibold text-gray-800 flex items-center gap-2">
                            <History size={18} className="text-brand-purple" />
                            Recent Journal Entries
                        </h2>
                        <button className="text-body-sm font-semibold text-brand-purple hover:underline">View All</button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left">
                            <thead>
                                <tr className="bg-gray-50/50 text-caption font-semibold text-gray-500 uppercase tracking-wider">
                                    <th className="px-6 py-3">Date</th>
                                    <th className="px-6 py-3">Description</th>
                                    <th className="px-6 py-3">Type</th>
                                    <th className="px-6 py-3 text-right">Amount</th>
                                    <th className="px-6 py-3 text-center">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {recentEntries.map((entry) => (
                                    <tr key={entry.id} className="hover:bg-gray-50/50 transition-colors">
                                        <td className="px-6 py-4 text-body-sm text-gray-600">{entry.date}</td>
                                        <td className="px-6 py-4 text-body-sm font-semibold text-gray-800">{entry.description}</td>
                                        <td className="px-6 py-4 text-body-sm">
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-label font-semibold ${entry.type === 'INCOME' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-50 text-gray-700'
                                                }`}>
                                                {entry.type}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-body-sm font-semibold text-gray-900 text-right">
                                            {formatCurrency(entry.amount)}
                                        </td>
                                        <td className="px-6 py-4 text-center">
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-label font-semibold bg-blue-50 text-blue-700">
                                                <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></div>
                                                {entry.status}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Quick Links / Actions */}
                <div className="space-y-6">
                    <div className="bg-[var(--brand-purple)] rounded-[4px] p-6 text-white relative overflow-hidden group">
                        <div className="absolute top-0 right-0 -mt-4 -mr-4 w-24 h-24 bg-white/10 rounded-full blur-2xl group-hover:bg-white/20 transition-all duration-700"></div>
                        <h3 className="text-title font-semibold text-white mb-2 flex items-center gap-2">
                            <BarChart3 size={20} className="text-brand-teal" />
                            Fiscal Year Summary
                        </h3>
                        <p className="text-white/70 text-label mb-4">Academic Year 2026</p>
                        <div className="space-y-4">
                            <div className="flex justify-between items-end">
                                <span className="text-body-sm text-white/80">Collection Target</span>
                                <span className="font-semibold text-white">85%</span>
                            </div>
                            <div className="w-full bg-white/20 rounded-[4px] h-2">
                                <div className="bg-brand-teal h-full rounded-[4px] transition-all duration-1000" style={{ width: '85%' }}></div>
                            </div>
                            <div className="pt-2">
                                <button className="w-full py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-[4px] text-body-sm font-semibold text-white transition-all">
                                    Generate Balance Sheet
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white rounded-[4px] border border-gray-100 p-6">
                        <h3 className="text-body-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
                            <AlertCircle size={18} className="text-amber-500" />
                            Critical Notifications
                        </h3>
                        <div className="space-y-3">
                            <NotificationItem
                                title="Unreconciled Bank Statement"
                                time="2 hours ago"
                                type="warning"
                            />
                            <NotificationItem
                                title="Pending Payroll Approval"
                                time="1 day ago"
                                type="info"
                            />
                            <NotificationItem
                                title="Missing Vendor Invoices (3)"
                                time="3 days ago"
                                type="error"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

const NotificationItem = ({ title, time, type }) => {
    const colors = {
        warning: 'bg-amber-500',
        info: 'bg-blue-500',
        error: 'bg-rose-500'
    };

    return (
        <div className="flex gap-3 items-start p-2 rounded-[4px] hover:bg-gray-50 transition-colors cursor-pointer">
            <div className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${colors[type] || 'bg-gray-400'}`}></div>
            <div>
                <h4 className="text-body-sm font-semibold text-gray-800 leading-tight">{title}</h4>
                <p className="text-caption text-gray-400 mt-1">{time}</p>
            </div>
        </div>
    );
};

export default AccountingManager;
