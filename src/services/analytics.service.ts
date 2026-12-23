import type { PipelineStage, Types } from 'mongoose';
import { ObjectId } from 'mongodb';
import { REQUEST_STATUSES } from '../models/CollectionRequest.js';
import { CollectionRequest } from '../models/CollectionRequest.js';
import { Payment } from '../models/Payment.js';
import { ServiceArea } from '../models/ServiceArea.js';
import { User } from '../models/User.js';
import { addIdFields } from '../utils/serialize.js';
import { REQUEST_LIST_POPULATE } from './request.service.js';

const WEIGHT_DECIMALS = 3;
const MONEY_DECIMALS = 2;

/** Rounds a numeric metric to a fixed number of decimal places (0 when null). */
function roundTo(value: number | null | undefined, decimals: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function roundWeight(value: number | null | undefined): number {
  return roundTo(value, WEIGHT_DECIMALS);
}

function roundMoney(value: number | null | undefined): number {
  return roundTo(value, MONEY_DECIMALS);
}

interface StatusCountRow {
  _id: string;
  count: number;
}

interface MonthlyCountRow {
  _id: { year: number; month: number };
  count: number;
}

interface MonthlyRevenueRow {
  _id: { year: number; month: number };
  revenue: number | null;
}

interface ItemTotalsRow {
  _id: null;
  totalWasteCollected: number | null;
  totalRecycledWaste: number | null;
  totalNonRecyclableWaste: number | null;
}

interface RoleCountRow {
  _id: string;
  count: number;
}

interface TotalRow {
  _id: null;
  total: number | null;
}

interface WasteByCategoryRow {
  categoryId: string;
  categoryName: string;
  totalWeight: number | null;
}

interface AreaStatsRow {
  _id: Types.ObjectId | string;
  collectionCount: number;
  totalWeight: number | null;
  area?: { name?: string; city?: string } | null;
}

interface RecyclingCenterRow {
  _id: string;
  totalWeight: number | null;
  recyclableWeight: number | null;
  nonRecyclableWeight: number | null;
  processedItems: number;
}

const MONTHLY_REQUEST_PIPELINE: PipelineStage[] = [
  {
    $group: {
      _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
      count: { $sum: 1 },
    },
  },
  { $sort: { '_id.year': 1, '_id.month': 1 } },
];

const MONTHLY_REVENUE_PIPELINE: PipelineStage[] = [
  { $match: { status: 'PAID' } },
  {
    $group: {
      _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
      revenue: { $sum: '$amount' },
    },
  },
  { $sort: { '_id.year': 1, '_id.month': 1 } },
];

const WASTE_BY_CATEGORY_MATCH = {
  'items.actualWeight': { $exists: true, $ne: null },
};

function formatMonthLabel(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function buildStatusCountMap(rows: StatusCountRow[]): Map<string, number> {
  return new Map(rows.map((row) => [row._id, row.count] as const));
}

function buildStatusDistribution(rows: StatusCountRow[]) {
  const counts = buildStatusCountMap(rows);
  return REQUEST_STATUSES.map((status) => ({
    status,
    count: counts.get(status) ?? 0,
  }));
}

function mapMonthlyCounts(rows: MonthlyCountRow[]) {
  return rows.map((row) => ({
    year: row._id.year,
    month: row._id.month,
    label: formatMonthLabel(row._id.year, row._id.month),
    count: row.count,
  }));
}

function mapMonthlyRevenue(rows: MonthlyRevenueRow[]) {
  return rows.map((row) => ({
    year: row._id.year,
    month: row._id.month,
    label: formatMonthLabel(row._id.year, row._id.month),
    revenue: roundMoney(row.revenue),
  }));
}

function mapWasteByCategory(rows: WasteByCategoryRow[]) {
  return rows.map((row) => ({
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    totalWeight: roundWeight(row.totalWeight),
  }));
}

async function getWasteByCategoryPipeline(match: Record<string, unknown>) {
  return CollectionRequest.aggregate<WasteByCategoryRow>([
    ...(Object.keys(match).length > 0 ? [{ $match: match }] : []),
    { $unwind: '$items' },
    { $match: WASTE_BY_CATEGORY_MATCH },
    {
      $group: {
        _id: '$items.categoryId',
        categoryName: { $first: '$items.categoryName' },
        totalWeight: { $sum: '$items.actualWeight' },
      },
    },
    { $sort: { totalWeight: -1 } },
    {
      $project: {
        _id: 0,
        categoryId: { $toString: '$_id' },
        categoryName: 1,
        totalWeight: 1,
      },
    },
  ]);
}

export interface AdminAnalyticsResult {
  summary: {
    totalCustomers: number;
    totalOperators: number;
    totalRequests: number;
    pendingRequests: number;
    scheduledPickups: number;
    completedRequests: number;
    totalWasteCollected: number;
    totalRecycledWaste: number;
    totalRevenue: number;
  };
  charts: {
    monthlyRequests: ReturnType<typeof mapMonthlyCounts>;
    monthlyRevenue: ReturnType<typeof mapMonthlyRevenue>;
    wasteByCategory: ReturnType<typeof mapWasteByCategory>;
    recycledVsNonRecycled: {
      recyclableWeight: number;
      nonRecyclableWeight: number;
    };
    areaStats: {
      areaId: string;
      areaName: string;
      city: string | null;
      collectionCount: number;
      totalWeight: number;
    }[];
    recyclingCenterStats: {
      recyclingCenter: string;
      totalWeight: number;
      recyclableWeight: number;
      nonRecyclableWeight: number;
      processedItems: number;
    }[];
    statusDistribution: { status: string; count: number }[];
  };
}

/** Computes platform-wide analytics entirely from MongoDB aggregation pipelines. */
export async function getAdminAnalytics(): Promise<AdminAnalyticsResult> {
  const [
    roleRows,
    statusRows,
    itemTotalsRows,
    revenueRows,
    monthlyRequestRows,
    monthlyRevenueRows,
    wasteByCategoryRows,
    areaRows,
    recyclingCenterRows,
  ] = await Promise.all([
    User.aggregate<RoleCountRow>([
      { $match: { role: { $in: ['CUSTOMER', 'OPERATOR'] } } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<StatusCountRow>([
      { $group: { _id: '$requestStatus', count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<ItemTotalsRow>([
      { $unwind: '$items' },
      {
        $group: {
          _id: null,
          totalWasteCollected: { $sum: '$items.actualWeight' },
          totalRecycledWaste: { $sum: '$items.recyclableWeight' },
          totalNonRecyclableWaste: { $sum: '$items.nonRecyclableWeight' },
        },
      },
    ]),
    Payment.aggregate<TotalRow>([
      { $match: { status: 'PAID' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    CollectionRequest.aggregate<MonthlyCountRow>(MONTHLY_REQUEST_PIPELINE),
    Payment.aggregate<MonthlyRevenueRow>(MONTHLY_REVENUE_PIPELINE),
    getWasteByCategoryPipeline({}),
    CollectionRequest.aggregate<AreaStatsRow>([
      { $unwind: '$items' },
      {
        $group: {
          _id: '$_id',
          areaId: { $first: '$areaId' },
          totalWeight: { $sum: '$items.actualWeight' },
        },
      },
      {
        $group: {
          _id: '$areaId',
          collectionCount: { $sum: 1 },
          totalWeight: { $sum: '$totalWeight' },
        },
      },
      {
        $lookup: {
          from: ServiceArea.collection.name,
          localField: '_id',
          foreignField: '_id',
          as: 'area',
        },
      },
      { $unwind: { path: '$area', preserveNullAndEmptyArrays: true } },
      { $sort: { totalWeight: -1, collectionCount: -1 } },
    ]),
    CollectionRequest.aggregate<RecyclingCenterRow>([
      { $unwind: '$items' },
      { $match: { 'items.recyclingCenter': { $exists: true, $nin: [null, ''] } } },
      {
        $group: {
          _id: '$items.recyclingCenter',
          totalWeight: { $sum: '$items.actualWeight' },
          recyclableWeight: { $sum: '$items.recyclableWeight' },
          nonRecyclableWeight: { $sum: '$items.nonRecyclableWeight' },
          processedItems: { $sum: 1 },
        },
      },
      { $sort: { totalWeight: -1 } },
    ]),
  ]);

  const roleCounts = new Map(roleRows.map((row) => [row._id, row.count] as const));
  const statusCounts = buildStatusCountMap(statusRows);
  const totalRequests = statusRows.reduce((sum, row) => sum + row.count, 0);
  const itemTotals = itemTotalsRows[0];
  const totalRevenue = revenueRows[0]?.total;

  const totalWasteCollected = roundWeight(itemTotals?.totalWasteCollected);
  const totalRecycledWaste = roundWeight(itemTotals?.totalRecycledWaste);

  return {
    summary: {
      totalCustomers: roleCounts.get('CUSTOMER') ?? 0,
      totalOperators: roleCounts.get('OPERATOR') ?? 0,
      totalRequests,
      pendingRequests: statusCounts.get('REQUESTED') ?? 0,
      scheduledPickups: statusCounts.get('SCHEDULED') ?? 0,
      completedRequests: statusCounts.get('COMPLETED') ?? 0,
      totalWasteCollected,
      totalRecycledWaste,
      totalRevenue: roundMoney(totalRevenue),
    },
    charts: {
      monthlyRequests: mapMonthlyCounts(monthlyRequestRows),
      monthlyRevenue: mapMonthlyRevenue(monthlyRevenueRows),
      wasteByCategory: mapWasteByCategory(wasteByCategoryRows),
      recycledVsNonRecycled: {
        recyclableWeight: totalRecycledWaste,
        nonRecyclableWeight: roundWeight(itemTotals?.totalNonRecyclableWaste),
      },
      areaStats: areaRows.map((row) => ({
        areaId: String(row._id),
        areaName: row.area?.name ?? 'Unknown area',
        city: row.area?.city ?? null,
        collectionCount: row.collectionCount,
        totalWeight: roundWeight(row.totalWeight),
      })),
      recyclingCenterStats: recyclingCenterRows.map((row) => ({
        recyclingCenter: row._id,
        totalWeight: roundWeight(row.totalWeight),
        recyclableWeight: roundWeight(row.recyclableWeight),
        nonRecyclableWeight: roundWeight(row.nonRecyclableWeight),
        processedItems: row.processedItems,
      })),
      statusDistribution: buildStatusDistribution(statusRows),
    },
  };
}

export interface OperatorAnalyticsResult {
  summary: {
    totalAssigned: number;
    newAssigned: number;
    scheduledPickups: number;
    collectedRequests: number;
    completedRequests: number;
    totalCollectedWeight: number;
  };
  charts: {
    monthlyCollections: ReturnType<typeof mapMonthlyCounts>;
    wasteByCategory: ReturnType<typeof mapWasteByCategory>;
  };
}

const OPERATOR_COLLECTED_STATUSES = ['COLLECTED', 'AWAITING_PAYMENT', 'PAID'] as const;

/** Computes analytics strictly scoped to a single operator's assignments. */
export async function getOperatorAnalytics(operatorId: string): Promise<OperatorAnalyticsResult> {
  const operatorObjectId = new ObjectId(operatorId);

  const [statusRows, weightRows, monthlyRows, wasteByCategoryRows] = await Promise.all([
    CollectionRequest.aggregate<StatusCountRow>([
      { $match: { operatorId: operatorObjectId } },
      { $group: { _id: '$requestStatus', count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<TotalRow>([
      { $match: { operatorId: operatorObjectId } },
      { $unwind: '$items' },
      { $group: { _id: null, total: { $sum: '$items.actualWeight' } } },
    ]),
    CollectionRequest.aggregate<MonthlyCountRow>([
      { $match: { operatorId: operatorObjectId } },
      ...MONTHLY_REQUEST_PIPELINE,
    ]),
    getWasteByCategoryPipeline({ operatorId: operatorObjectId }),
  ]);

  const statusCounts = buildStatusCountMap(statusRows);
  const totalAssigned = statusRows.reduce((sum, row) => sum + row.count, 0);
  const collectedRequests = OPERATOR_COLLECTED_STATUSES.reduce(
    (sum, status) => sum + (statusCounts.get(status) ?? 0),
    0,
  );

  return {
    summary: {
      totalAssigned,
      newAssigned: statusCounts.get('APPROVED') ?? 0,
      scheduledPickups: statusCounts.get('SCHEDULED') ?? 0,
      collectedRequests,
      completedRequests: statusCounts.get('COMPLETED') ?? 0,
      totalCollectedWeight: roundWeight(weightRows[0]?.total),
    },
    charts: {
      monthlyCollections: mapMonthlyCounts(monthlyRows),
      wasteByCategory: mapWasteByCategory(wasteByCategoryRows),
    },
  };
}

export interface CustomerAnalyticsResult {
  summary: {
    totalRequests: number;
    pendingRequests: number;
    scheduledPickups: number;
    completedCollections: number;
    totalWasteCollected: number;
    totalAmountPaid: number;
  };
  statusOverview: { status: string; count: number }[];
  recentRequests: Record<string, unknown>[];
}

/** Computes analytics strictly scoped to a single customer's requests/payments. */
export async function getCustomerAnalytics(customerId: string): Promise<CustomerAnalyticsResult> {
  const customerObjectId = new ObjectId(customerId);

  const [statusRows, weightRows, paidRows, recentRequests] = await Promise.all([
    CollectionRequest.aggregate<StatusCountRow>([
      { $match: { customerId: customerObjectId } },
      { $group: { _id: '$requestStatus', count: { $sum: 1 } } },
    ]),
    CollectionRequest.aggregate<TotalRow>([
      { $match: { customerId: customerObjectId } },
      { $unwind: '$items' },
      { $group: { _id: null, total: { $sum: '$items.actualWeight' } } },
    ]),
    Payment.aggregate<TotalRow>([
      { $match: { customerId: customerObjectId, status: 'PAID' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    CollectionRequest.find({ customerId: customerObjectId })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate(REQUEST_LIST_POPULATE)
      .lean(),
  ]);

  const statusCounts = buildStatusCountMap(statusRows);
  const totalRequests = statusRows.reduce((sum, row) => sum + row.count, 0);

  return {
    summary: {
      totalRequests,
      pendingRequests: statusCounts.get('REQUESTED') ?? 0,
      scheduledPickups: statusCounts.get('SCHEDULED') ?? 0,
      completedCollections: statusCounts.get('COMPLETED') ?? 0,
      totalWasteCollected: roundWeight(weightRows[0]?.total),
      totalAmountPaid: roundMoney(paidRows[0]?.total),
    },
    statusOverview: buildStatusDistribution(statusRows),
    recentRequests: addIdFields(
      recentRequests as unknown as Record<string, unknown>[],
    ) as Record<string, unknown>[],
  };
}
