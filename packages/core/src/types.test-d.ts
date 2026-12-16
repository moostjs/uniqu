import { describe, expectTypeOf, it } from 'vitest'
import type {
  AggregateControls,
  AggregateQuery,
  AggregateResult,
  BucketExpr,
  ComparisonOp,
  FieldOps,
  FieldOpsFor,
  FilterExpr,
  NavOf,
  OwnOf,
  RelationPredicate,
  Uniquery,
  CalendarBucketLabel,
  InsightOp,
  ResolveAlias,
  SelectExpr,
  NumericKeys,
  NullsPlacement,
  UniqueryControls,
  ValidGroupBy,
  ValidAggSort,
  AggregateExpr,
  AggregateStage,
  NestedAggregateControls,
  NestedAggregateQuery,
  NestedAggregateResult,
  StageRow,
  ValidNested,
  ValidControls,
  ExactNumeric,
  DecimalText,
  TypedWithRelation,
} from './types'

interface Ticket {
  status: string
  openedAt: number
  closedAt?: number
  reviewedAt: number | null
  points: number
}

declare function aggregate<const Q extends AggregateQuery<Ticket>>(
  q: Q & ValidGroupBy<Ticket, Q> & ValidAggSort<Ticket, Q> & ValidControls<AggregateControls<Ticket>, Q>,
): Q['controls']['$select'] extends readonly (string | object)[]
  ? AggregateResult<Ticket, NonNullable<Q['controls']['$select']>, Q['controls']['$groupBy']>[]
  : never

describe('ResolveAlias', () => {
  it('uses $as when present', () => {
    expectTypeOf<ResolveAlias<{ $bucket: 'week'; $field: 'openedAt'; $as: 'wk' }>>().toEqualTypeOf<'wk'>()
    expectTypeOf<ResolveAlias<{ $fn: 'sum'; $field: 'points'; $as: 'total' }>>().toEqualTypeOf<'total'>()
  })

  it('defaults to {unit}_{field} for buckets and {fn}_{field} for aggregates', () => {
    expectTypeOf<ResolveAlias<{ $bucket: 'week'; $field: 'openedAt' }>>().toEqualTypeOf<'week_openedAt'>()
    expectTypeOf<ResolveAlias<{ $fn: 'sum'; $field: 'points' }>>().toEqualTypeOf<'sum_points'>()
  })

  it('spells count(*) as count_star, matching the runtime and the URL parser', () => {
    expectTypeOf<ResolveAlias<{ $fn: 'count'; $field: '*' }>>().toEqualTypeOf<'count_star'>()
  })

  it('defaults countDistinct to countDistinct_{field}', () => {
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: 'status' }>>().toEqualTypeOf<'countDistinct_status'>()
  })
})

describe('AggregateResult', () => {
  it('types a bucket as a label and aggregates as numbers', () => {
    type Sel = [{ $bucket: 'week'; $field: 'openedAt'; $as: 'week' }, { $fn: 'count'; $field: '*'; $as: 'n' }]
    expectTypeOf<keyof AggregateResult<Ticket, Sel>>().toEqualTypeOf<'week' | 'n'>()
    expectTypeOf<AggregateResult<Ticket, Sel>['n']>().toEqualTypeOf<number>()
    expectTypeOf<CalendarBucketLabel>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['week']>().toEqualTypeOf<string>()
  })

  it('adds no empty member without expression entries, so a typed row equals the written one', () => {
    type Sel = ['status', { $fn: 'count'; $field: '*'; $as: 'n' }, { $bucket: 'week'; $field: 'openedAt'; $as: 'week' }]
    expectTypeOf<AggregateResult<Ticket, Sel>>().toEqualTypeOf<
      { status: string } & { n: number } & { week: string }
    >()
  })

  it('types expression entries as number | null', () => {
    type Sel = [{ $fn: 'count'; $field: '*'; $as: 'n' }, { $expr: 'n'; $as: 'x' }]
    expectTypeOf<AggregateResult<Ticket, Sel>['x']>().toEqualTypeOf<number | null>()
  })

  it('uses the default bucket alias', () => {
    type Sel = [{ $bucket: 'week'; $field: 'openedAt' }, { $bucket: 'hour'; $field: 'openedAt' }, 'status']
    expectTypeOf<AggregateResult<Ticket, Sel>['week_openedAt']>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['hour_openedAt']>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['status']>().toEqualTypeOf<string>()
  })

  it('is nullable over an optional or nullable source', () => {
    type Sel = [{ $bucket: 'day'; $field: 'closedAt'; $as: 'closed' }, { $bucket: 'day'; $field: 'reviewedAt'; $as: 'reviewed' }]
    expectTypeOf<AggregateResult<Ticket, Sel>['closed']>().toEqualTypeOf<string | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['reviewed']>().toEqualTypeOf<string | null>()
  })

  it('infers through an aggregate() signature', () => {
    const rows = aggregate({
      controls: {
        $select: [
          { $bucket: 'week', $field: 'openedAt', $tz: 'Europe/Berlin', $weekStart: 'sun', $as: 'week' },
          'status',
          { $fn: 'count', $field: '*', $as: 'n' },
        ],
        $groupBy: ['week', 'status'],
      },
    })
    expectTypeOf(rows[0].week).toEqualTypeOf<string>()
    expectTypeOf(rows[0].status).toEqualTypeOf<string>()
    expectTypeOf(rows[0].n).toEqualTypeOf<number>()
  })

  it('types countDistinct as a number, under its default alias', () => {
    const rows = aggregate({
      controls: {
        $select: ['status', { $fn: 'countDistinct', $field: 'openedAt' }],
        $groupBy: ['status'],
      },
    })
    expectTypeOf(rows[0].countDistinct_openedAt).toEqualTypeOf<number>()
  })
})

describe('ValidGroupBy', () => {
  it('accepts dimensions and bucket aliases', () => {
    aggregate({
      controls: {
        $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $bucket: 'month', $field: 'openedAt' }],
        $groupBy: ['day', 'status', 'month_openedAt'],
      },
    })
  })

  it('rejects a typo and an undeclared alias', () => {
    aggregate({
      controls: {
        $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }],
        // @ts-expect-error — 'stauts' is neither a dimension nor a bucket alias
        $groupBy: ['day', 'stauts'],
      },
    })
    aggregate({
      controls: {
        $select: ['status'],
        // @ts-expect-error — no bucket declares the alias 'week'
        $groupBy: ['week'],
      },
    })
  })
})

describe('ValidAggSort (aggregate $sort keys)', () => {
  it('accepts a dimension, a computed alias, a default alias, bucket and expression aliases', () => {
    const rows = aggregate({
      controls: {
        $groupBy: ['status', 'week_openedAt', 'd'],
        $select: [
          'status',
          { $bucket: 'week', $field: 'openedAt' },
          { $bucket: 'day', $field: 'openedAt', $as: 'd' },
          { $fn: 'count', $field: '*' },
          { $fn: 'sum', $field: 'points', $as: 'total' },
          { $expr: { $op: '/', $args: ['total', 'count_star'] }, $as: 'avgPts' },
        ],
        $sort: { status: 1, week_openedAt: -1, d: 1, count_star: -1, total: -1, avgPts: 1 },
      },
    })
    expectTypeOf(rows[0].total).toEqualTypeOf<number>()
    // a $groupBy key that is not selected is a sort name too
    aggregate({
      controls: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }], $sort: { status: 1 } },
    })
  })

  it('rejects a misspelled key, at that key', () => {
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
        $sort: {
          n: -1,
          // @ts-expect-error — 'nn' is neither a $groupBy key nor a $select field or alias
          nn: 1,
        },
      },
    })
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'sum', $field: 'points', $as: 'total' }],
        $sort: {
          // @ts-expect-error — 'points' is a table field, not a column of the result
          points: 1,
        },
      },
    })
  })

  it('passes without $sort and for a query that is not a literal', () => {
    aggregate({ controls: { $groupBy: ['status'], $select: ['status'] } })
    expectTypeOf<ValidAggSort<Ticket, { controls: { $groupBy: ['status'] } }>>().toEqualTypeOf<unknown>()
    expectTypeOf<ValidAggSort<Ticket, AggregateQuery<Ticket>>>().toEqualTypeOf<unknown>()
  })

  it('passes a $sort whose keys are not literal (sort state)', () => {
    const order: Record<string, 1 | -1> = { n: -1 }
    aggregate({
      controls: { $groupBy: ['status'], $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }], $sort: order },
    })
    const key = 'n' as 'status' | 'n'
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
        $sort: { [key]: -1 as 1 | -1 },
      },
    })
    // a const literal computed key is still checked
    const typo = 'nn'
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
        // @ts-expect-error — 'nn' is not a column of the result
        $sort: { [typo]: 1 },
      },
    })
  })

  it('leaves a two-level query ($from) to the outer stage', () => {
    expectTypeOf<
      ValidAggSort<Ticket, { controls: { $from: { controls: { $groupBy: ['status'] } }; $sort: { anything: 1 } } }>
    >().toEqualTypeOf<unknown>()
  })
})

describe('AggregateResult: sum / avg over a decimal (string) field', () => {
  interface Sale {
    region: string
    total: decimal
    discount: decimal | null
    rebate?: decimal
    qty: number
    weight?: number
    raw: any
    meta: unknown
  }
  type Row = AggregateResult<
    Sale,
    [
      { $fn: 'sum'; $field: 'total'; $as: 'revenue' },
      { $fn: 'avg'; $field: 'total'; $as: 'avgTotal' },
      { $fn: 'sum'; $field: 'total' },
      { $fn: 'sum'; $field: 'discount'; $as: 'disc' },
      { $fn: 'sum'; $field: 'qty'; $as: 'units' },
      { $fn: 'avg'; $field: 'weight'; $as: 'avgWeight' },
      { $fn: 'sum'; $field: 'raw'; $as: 'r' },
      { $fn: 'avg'; $field: 'meta'; $as: 'm' },
      { $fn: 'count'; $field: 'total'; $as: 'n' },
      { $fn: 'countDistinct'; $field: 'total'; $as: 'nd' },
      { $fn: 'max'; $field: 'total'; $as: 'top' },
      { $fn: 'sum'; $field: 'rebate'; $as: 'rebates' },
      { $fn: 'avg'; $field: 'rebate'; $as: 'avgRebate' },
      { $fn: 'max'; $field: 'rebate'; $as: 'topRebate' },
    ]
  >

  it('keeps the field type over a field that is not a number', () => {
    expectTypeOf<Row['revenue']>().toEqualTypeOf<decimal>()
    expectTypeOf<Row['avgTotal']>().toEqualTypeOf<decimal>()
    expectTypeOf<Row['sum_total']>().toEqualTypeOf<decimal>()
    expectTypeOf<Row['disc']>().toEqualTypeOf<decimal | null>()
  })

  // Why: an optional decimal's sum / avg / max were typed `| undefined`, but a group whose values
  // are all missing answers `null` on every adapter.
  it('answers a missing value of an optional decimal with null, never undefined', () => {
    expectTypeOf<Row['rebates']>().toEqualTypeOf<decimal | null>()
    expectTypeOf<Row['avgRebate']>().toEqualTypeOf<DecimalText | null>()
    expectTypeOf<Row['topRebate']>().toEqualTypeOf<decimal | null>()
  })

  it('stays number over a number field, an untyped field, and for count / countDistinct', () => {
    expectTypeOf<Row['units']>().toEqualTypeOf<number>()
    // an optional number field: a group whose values are all missing averages to null
    expectTypeOf<Row['avgWeight']>().toEqualTypeOf<number | null>()
    expectTypeOf<Row['r']>().toEqualTypeOf<number>()
    expectTypeOf<Row['m']>().toEqualTypeOf<number>()
    expectTypeOf<Row['n']>().toEqualTypeOf<number>()
    expectTypeOf<Row['nd']>().toEqualTypeOf<number>()
    expectTypeOf<Row['top']>().toEqualTypeOf<decimal>()
  })
})

describe('control types', () => {
  it('SelectExpr accepts BucketExpr in its array form', () => {
    expectTypeOf<BucketExpr<'openedAt'>>().toExtend<Extract<SelectExpr<Ticket>, unknown[]>[number]>()
    const sel: SelectExpr<Ticket> = ['status', { $bucket: 'day', $field: 'openedAt' }]
    expectTypeOf(sel).toExtend<SelectExpr<Ticket>>()
  })

  it('AggregateControls.$select constrains the bucket source to dimensions', () => {
    const ok: AggregateControls<Ticket, 'openedAt' | 'status'> = {
      $groupBy: ['day'],
      $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Ticket, 'openedAt' | 'status'>>()
    const bad: AggregateControls<Ticket, 'openedAt' | 'status'> = {
      $groupBy: ['day'],
      // @ts-expect-error — 'points' is not a dimension
      $select: [{ $bucket: 'day', $field: 'points', $as: 'day' }],
    }
    expectTypeOf(bad).toExtend<object>()
  })

  it('AggregateControls.$select: countDistinct over dimensions and measures, * only for count', () => {
    const ok: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      $select: [
        { $fn: 'count', $field: '*' },
        { $fn: 'countDistinct', $field: 'points' },
        { $fn: 'countDistinct', $field: 'status' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Ticket, 'status', 'points'>>()
    const notAField: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — 'openedAt' is neither a dimension nor a measure here
      $select: [{ $fn: 'countDistinct', $field: 'openedAt' }],
    }
    expectTypeOf(notAField).toExtend<object>()
    const dimSum: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — other aggregates stay limited to measures
      $select: [{ $fn: 'min', $field: 'status' }],
    }
    expectTypeOf(dimSum).toExtend<object>()
    const bad: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — a distinct count needs a field
      $select: [{ $fn: 'countDistinct', $field: '*' }],
    }
    expectTypeOf(bad).toExtend<object>()
    const sumStar: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — only count accepts '*'
      $select: [{ $fn: 'sum', $field: '*' }],
    }
    expectTypeOf(sumStar).toExtend<object>()
  })

  it('rejects an unknown unit and week start', () => {
    // @ts-expect-error — not a BucketUnit
    const unit: BucketExpr = { $bucket: 'fortnight', $field: 'openedAt' }
    // @ts-expect-error — not a WeekStart
    const ws: BucketExpr = { $bucket: 'week', $field: 'openedAt', $weekStart: 'sunday' }
    expectTypeOf(unit).toExtend<BucketExpr>()
    expectTypeOf(ws).toExtend<BucketExpr>()
  })

  it('UniqueryControls.$groupBy admits a bucket alias', () => {
    const c: UniqueryControls<Ticket> = {
      $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }],
      $groupBy: ['day', 'status'],
    }
    expectTypeOf(c).toExtend<UniqueryControls<Ticket>>()
  })

  it("InsightOp includes '$bucket'", () => {
    expectTypeOf<'$bucket'>().toExtend<InsightOp>()
  })
})

describe('relational predicates', () => {
  interface TeamOwn { id: string; name: string }
  interface TeamT { __ownProps: TeamOwn; __navProps: {} }
  interface TicketOwn { key: string; teamId: string; status: string }
  type TicketNav = { team: TeamT; issues: IssueT[] }
  interface TicketT { __ownProps: TicketOwn; __navProps: TicketNav }
  interface IssueOwn { id: number; title: string; ticketKey: string | null }
  type IssueNav = { ticket: TicketT }
  interface IssueT { __ownProps: IssueOwn; __navProps: IssueNav }

  it('typed nav key accepts $some / $none over the target own props', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      title: 'x',
      ticket: { $some: { status: 'open', teamId: { $in: ['t1'] } }, $none: {} },
    }
    expectTypeOf(f).toExtend<FilterExpr<IssueOwn, IssueNav>>()
  })

  it('nests through the target nav props, including to-many targets', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      ticket: { $some: { team: { $none: { name: 'x' } }, issues: { $some: { title: 'y' } } } },
    }
    expectTypeOf(f).toExtend<FilterExpr<IssueOwn, IssueNav>>()
    const q: Uniquery<IssueOwn, IssueNav> = {
      filter: { $or: [{ ticket: { $some: { status: 'open' } } }, { $not: { ticket: { $none: {} } } }] },
    }
    expectTypeOf(q).toExtend<Uniquery<IssueOwn, IssueNav>>()
  })

  it('optional nav keys are typed through their target too', () => {
    type OptNav = { ticket?: TicketT; labels?: TicketT[] | null }
    const f: FilterExpr<IssueOwn, OptNav> = { ticket: { $some: { status: 'open' } }, labels: { $none: {} } }
    expectTypeOf(f).toExtend<FilterExpr<IssueOwn, OptNav>>()
    const bad: FilterExpr<IssueOwn, OptNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      ticket: { $some: { nope: 1 } },
    }
    expectTypeOf(bad).toExtend<object>()
  })

  it('rejects an unknown target field', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      ticket: { $some: { nope: 1 } },
    }
    expectTypeOf(f).toExtend<object>()
  })

  it('rejects $some on an own field', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      // @ts-expect-error — title is not a navigation field
      title: { $some: {} },
    }
    expectTypeOf(f).toExtend<object>()
  })

  it('$with sub-filters are typed through the target nav props', () => {
    const q: Uniquery<IssueOwn, IssueNav> = {
      controls: { $with: [{ name: 'ticket', filter: { team: { $some: { name: 'x' } } } }] },
    }
    expectTypeOf(q).toExtend<Uniquery<IssueOwn, IssueNav>>()
  })

  it('$with sub-filters on an OPTIONAL / nullable nav are fully typed through the target', () => {
    type OptNav = { ticket?: TicketT | null; issues?: IssueT[] }
    const ok: Uniquery<IssueOwn, OptNav> = {
      controls: {
        $with: [
          // nested predicate inside a $with filter compiles exactly like at the root
          { name: 'ticket', filter: { status: 'open', team: { $some: { name: 'x' } } } },
          { name: 'issues', filter: { title: 'y', ticket: { $none: {} } } },
        ],
      },
    }
    expectTypeOf(ok).toExtend<Uniquery<IssueOwn, OptNav>>()
    const badKey: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      controls: { $with: [{ name: 'ticket', filter: { nope: 1 } }] },
    }
    const badValue: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — status is a string
      controls: { $with: [{ name: 'ticket', filter: { status: 42 } }] },
    }
    expectTypeOf(badKey).toExtend<object>()
    expectTypeOf(badValue).toExtend<object>()
  })

  it('$with controls on an OPTIONAL / nullable nav are typed through the target', () => {
    type OptNav = { ticket?: TicketT | null; issues?: IssueT[] }
    const ok: Uniquery<IssueOwn, OptNav> = {
      controls: {
        $with: [
          { name: 'ticket', controls: { $select: ['status', 'teamId'], $sort: { key: 1 }, $nulls: { key: 'last' } } },
          { name: 'issues', controls: { $select: ['title'], $sort: { id: -1 }, $limit: 5 } },
        ],
      },
    }
    expectTypeOf(ok).toExtend<Uniquery<IssueOwn, OptNav>>()
    const badSelect: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — 'titel' is not an Issue field
      controls: { $with: [{ name: 'issues', controls: { $select: ['titel'] } }] },
    }
    const badSort: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      controls: { $with: [{ name: 'ticket', controls: { $sort: { nope: 1 } } }] },
    }
    const badKeyword: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — '$limitt' is not a control
      controls: { $with: [{ name: 'issues', controls: { $limit: 5, $limitt: 5 } }] },
    }
    expectTypeOf(badSelect).toExtend<object>()
    expectTypeOf(badSort).toExtend<object>()
    expectTypeOf(badKeyword).toExtend<object>()
  })

  it('nested $with controls stay typed two levels deep through optional navs', () => {
    interface OptTicketT { __ownProps: TicketOwn; __navProps: { team?: TeamT; issues?: OptIssueT[] } }
    interface OptIssueT { __ownProps: IssueOwn; __navProps: { ticket?: OptTicketT | null } }
    type Nav = OptIssueT['__navProps']
    const ok: Uniquery<IssueOwn, Nav> = {
      controls: {
        $with: [
          {
            name: 'ticket',
            controls: {
              $select: ['status'],
              $with: ['team', { name: 'issues', filter: { title: 'x' }, controls: { $select: ['title'], $sort: { id: -1 } } }],
            },
          },
        ],
      },
    }
    expectTypeOf(ok).toExtend<Uniquery<IssueOwn, Nav>>()
    const badName: Uniquery<IssueOwn, Nav> = {
      controls: {
        $with: [
          {
            name: 'ticket',
            // @ts-expect-error — 'labels' is not a Ticket relation
            controls: { $with: ['labels'] },
          },
        ],
      },
    }
    const badField: Uniquery<IssueOwn, Nav> = {
      controls: {
        $with: [
          {
            name: 'ticket',
            controls: {
              $with: [
                // @ts-expect-error — 'titel' is not an Issue field
                { name: 'issues', controls: { $select: ['titel'] } },
              ],
            },
          },
        ],
      },
    }
    expectTypeOf(badName).toExtend<object>()
    expectTypeOf(badField).toExtend<object>()
  })

  it('a $with target without __ownProps keeps untyped controls', () => {
    interface PlainRow { a: number }
    type PlainNav = { rows?: PlainRow[] }
    const q: Uniquery<IssueOwn, PlainNav> = {
      controls: { $with: [{ name: 'rows', controls: { $select: ['anything'], $sort: { other: 1 } } }] },
    }
    expectTypeOf(q).toExtend<Uniquery<IssueOwn, PlainNav>>()
  })

  it('readonly to-many nav arrays type their operands through the element', () => {
    type RoNav = { issues: readonly IssueT[] }
    const ok: FilterExpr<TicketOwn, RoNav> = { issues: { $some: { title: 'x' } } }
    expectTypeOf(ok).toExtend<FilterExpr<TicketOwn, RoNav>>()
    const bad: FilterExpr<TicketOwn, RoNav> = {
      // @ts-expect-error — 'nope' is not an Issue field
      issues: { $some: { nope: 1 } },
    }
    expectTypeOf(bad).toExtend<object>()
  })

  it('OwnOf / NavOf do not distribute over a nullable entity', () => {
    expectTypeOf<OwnOf<TicketT | undefined>>().toEqualTypeOf<Record<string, unknown>>()
    expectTypeOf<OwnOf<TicketT>>().toEqualTypeOf<TicketOwn>()
    expectTypeOf<NavOf<TicketT | undefined>>().toEqualTypeOf<{}>()
    expectTypeOf<NavOf<TicketT>>().toEqualTypeOf<TicketNav>()
  })

  it('untyped filters are unchanged (any key, predicates allowed by shape)', () => {
    const a: FilterExpr = { anything: 1, 'a.b': { $gt: 2 } }
    const b: FilterExpr = { ticket: { $some: { x: 1 } } }
    const c: FilterExpr<IssueOwn> = { title: 'x' }
    expectTypeOf(a).toExtend<FilterExpr>()
    expectTypeOf(b).toExtend<FilterExpr>()
    expectTypeOf(c).toExtend<FilterExpr<IssueOwn>>()
    expectTypeOf<RelationPredicate>().toHaveProperty('$some')
  })

  it("InsightOp includes '$some' / '$none'", () => {
    expectTypeOf<'$some'>().toExtend<InsightOp>()
    expectTypeOf<'$none'>().toExtend<InsightOp>()
  })
})

describe('arithmetic expressions, first / last and $rowOrder', () => {
  const select = [
    'status',
    { $fn: 'sum', $expr: { $op: '*', $args: ['points', 2] }, $as: 'weighted' },
    { $expr: { $op: '/', $args: ['weighted', 'n'] }, $as: 'ratio' },
    { $fn: 'count', $field: '*', $as: 'n' },
    { $fn: 'first', $field: 'closedAt', $as: 'firstClosed' },
    { $fn: 'last', $field: 'status', $as: 'lastStatus' },
  ] as const
  type Sel = typeof select

  it('infers number | null for expressions and T[F] for first / last', () => {
    // Why: an optional field's first / last / min / max was typed `| undefined`, but every adapter
    // answers a missing value with `null` — a `!== undefined` guard let `null` through.
    expectTypeOf<AggregateResult<Ticket, Sel>['weighted']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['ratio']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['n']>().toEqualTypeOf<number>()
    expectTypeOf<AggregateResult<Ticket, Sel>['firstClosed']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['lastStatus']>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['status']>().toEqualTypeOf<string>()
  })

  it('resolves the alias of the new entries', () => {
    expectTypeOf<ResolveAlias<{ $expr: 1; $as: 'r' }>>().toEqualTypeOf<'r'>()
    expectTypeOf<ResolveAlias<{ $fn: 'sum'; $expr: 1; $as: 'r' }>>().toEqualTypeOf<'r'>()
    expectTypeOf<ResolveAlias<{ $fn: 'first'; $field: 'points' }>>().toEqualTypeOf<'first_points'>()
  })

  it('accepts the new entries and $rowOrder in the controls', () => {
    const q: AggregateQuery<Ticket> = {
      controls: {
        $groupBy: ['status'],
        $select: [
          'status',
          { $fn: 'first', $field: 'points', $as: 'f' },
          { $fn: 'sum', $expr: 'points', $as: 's' },
          { $expr: { $op: '+', $args: ['s', 1] }, $as: 'e' },
        ],
        $rowOrder: { openedAt: 1, points: -1 },
      },
    }
    expectTypeOf(q).toExtend<AggregateQuery<Ticket>>()
    const bad: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — direction must be 1 | -1
      $rowOrder: { openedAt: 2 },
    }
    expectTypeOf(bad).toExtend<object>()
    const ctl: UniqueryControls<Ticket> = { $rowOrder: { points: 1 } }
    expectTypeOf(ctl).toExtend<UniqueryControls<Ticket>>()
  })

  it("InsightOp includes 'first' and 'last'", () => {
    expectTypeOf<'first'>().toExtend<InsightOp>()
  })
})

describe('NumericKeys', () => {
  interface Row {
    id: number
    title: string
    price: number
    discount?: number | null
    flag: boolean
  }

  it('lists the numeric keys of a concrete record', () => {
    expectTypeOf<NumericKeys<Row>>().toEqualTypeOf<'id' | 'price' | 'discount'>()
  })

  it('falls back to string for an untyped record, any, or no numeric key', () => {
    expectTypeOf<NumericKeys<Record<string, unknown>>>().toEqualTypeOf<string>()
    expectTypeOf<NumericKeys<any>>().toEqualTypeOf<string>()
    expectTypeOf<NumericKeys<{ a: string }>>().toEqualTypeOf<string>()
  })

  it('types the operands of a row-level aggregate in SelectExpr<T>', () => {
    const ok: SelectExpr<Row> = [{ $fn: 'sum', $expr: { $op: '*', $args: ['price', 2] }, $as: 'x' }]
    expectTypeOf(ok).toExtend<SelectExpr<Row>>()
    // @ts-expect-error — `title` is not a numeric field
    const bad: SelectExpr<Row> = [{ $fn: 'sum', $expr: { $op: '*', $args: ['title', 2] }, $as: 'x' }]
    void bad
    // an untyped record keeps accepting any name
    const loose: SelectExpr = [{ $fn: 'sum', $expr: 'anything', $as: 'x' }]
    expectTypeOf(loose).toExtend<SelectExpr>()
  })

  // Why: the typed aggregate controls' rule — a typed table with no number field offers no
  // operand (number literals only); only an untyped table falls back to any name.
  it('allows only number literals in SelectExpr<T> for a typed table with no number field', () => {
    // @ts-expect-error — `amount` is a decimal, and the table has no number operand
    const bad: SelectExpr<Ledger> = [{ $fn: 'sum', $expr: 'amount', $as: 'x' }]
    const ctl: UniqueryControls<Ledger> = {
      // @ts-expect-error — `fee` is a long, in UniqueryControls.$select as well
      $select: [{ $fn: 'avg', $expr: { $op: '*', $args: ['fee', 2] }, $as: 'x' }],
    }
    const literal: SelectExpr<Ledger> = ['amount', { $fn: 'sum', $expr: { $op: '*', $args: [2, 3] }, $as: 'x' }]
    const anyTable: SelectExpr<any> = [{ $fn: 'sum', $expr: 'anything', $as: 'x' }]
    void bad
    void ctl
    expectTypeOf(literal).toExtend<SelectExpr<Ledger>>()
    expectTypeOf(anyTable).toExtend<SelectExpr<any>>()
  })
})

describe('$nulls', () => {
  it('constrains keys like $sort and values to first | last', () => {
    const ok: UniqueryControls<Ticket> = { $sort: { closedAt: -1 }, $nulls: { closedAt: 'last' } }
    expectTypeOf(ok).toExtend<UniqueryControls<Ticket>>()
    // @ts-expect-error — not a field of Ticket
    const badKey: UniqueryControls<Ticket> = { $nulls: { bogus: 'first' } }
    // @ts-expect-error — not a placement
    const badValue: UniqueryControls<Ticket> = { $nulls: { closedAt: 'middle' } }
    void badKey
    void badValue
    expectTypeOf<NonNullable<AggregateControls['$nulls']>>().toEqualTypeOf<Record<string, NullsPlacement>>()
  })
})

describe('countDistinct over several fields (FW-41)', () => {
  it('a field list only for countDistinct', () => {
    expectTypeOf<AggregateExpr<'countDistinct', 'a' | 'b'>['$field']>().toEqualTypeOf<'a' | 'b' | readonly ('a' | 'b')[]>()
    expectTypeOf<AggregateExpr<'sum', 'a'>['$field']>().toEqualTypeOf<'a'>()
    // untyped: any function name, so a list is admitted by shape (validation is core's)
    expectTypeOf<AggregateExpr['$field']>().toEqualTypeOf<string | readonly string[]>()
    const ok: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      $select: [{ $fn: 'countDistinct', $field: ['status', 'points'], $as: 'n' }],
    }
    expectTypeOf(ok).toExtend<object>()
    const notCd: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — only countDistinct takes a field list
      $select: [{ $fn: 'sum', $field: ['points'] }],
    }
    expectTypeOf(notCd).toExtend<object>()
    const notField: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — 'openedAt' is neither a dimension nor a measure here
      $select: [{ $fn: 'countDistinct', $field: ['status', 'openedAt'] }],
    }
    expectTypeOf(notField).toExtend<object>()
  })

  it('default alias joins the fields with _', () => {
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: readonly ['status', 'points'] }>>().toEqualTypeOf<'countDistinct_status_points'>()
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: ['a', 'b', 'c'] }>>().toEqualTypeOf<'countDistinct_a_b_c'>()
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: string[] }>>().toEqualTypeOf<`countDistinct_${string}`>()
  })

  it('infers a number under the default alias through aggregate()', () => {
    const rows = aggregate({
      controls: {
        $select: ['status', { $fn: 'countDistinct', $field: ['openedAt', 'points'] }],
        $groupBy: ['status'],
      },
    })
    expectTypeOf(rows[0].countDistinct_openedAt_points).toEqualTypeOf<number>()
  })
})

describe('conditional aggregates (FW-43)', () => {
  it('$where is typed against the table in AggregateControls', () => {
    const ok: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      $select: [
        { $fn: 'count', $field: '*', $as: 'open', $where: { status: 'open', points: { $gt: 1 } } },
        { $fn: 'countDistinct', $field: ['status', 'points'], $as: 'n', $where: { $or: [{ points: 1 }, { closedAt: { $exists: true } }] } },
        { $fn: 'sum', $expr: { $op: '*', $args: ['points', 2] }, $as: 's', $where: { status: { $ne: 'x' } } },
      ],
    }
    expectTypeOf(ok).toExtend<object>()
    const badValue: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — points is a number
      $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { points: 'many' } }],
    }
    expectTypeOf(badValue).toExtend<object>()
    const badField: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — not a field of Ticket
      $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { nope: 1 } }],
    }
    expectTypeOf(badField).toExtend<object>()
  })
})

declare function nested<const Q extends NestedAggregateQuery<Ticket>>(
  q: Q & ValidNested<Ticket, Q> & ValidControls<NestedAggregateControls<Ticket>, Q>,
): NestedAggregateResult<Ticket, Q>[]

describe('two-level aggregates (FW-42)', () => {
  it('AggregateControls.$from is never: a nested query does not fit the single-level signature', () => {
    const single: AggregateControls<Ticket> = {
      $groupBy: [],
      // @ts-expect-error — $from belongs to NestedAggregateControls
      $from: { $groupBy: ['status'] },
    }
    expectTypeOf(single).toExtend<object>()
    expectTypeOf<NestedAggregateQuery<Ticket>>().not.toExtend<AggregateQuery<Ticket>>()
    expectTypeOf<AggregateQuery<Ticket>>().not.toExtend<NestedAggregateQuery<Ticket>>()
  })

  it('StageRow: $groupBy keys (selected or not) plus the computed entries', () => {
    type S = {
      $groupBy: ['status', 'day']
      $select: [
        { $bucket: 'day'; $field: 'openedAt'; $as: 'day' },
        { $fn: 'count'; $field: '*'; $as: 'n' },
        { $fn: 'max'; $field: 'closedAt'; $as: 'lastClosed' },
        { $fn: 'countDistinct'; $field: ['points', 'status'] },
      ]
    }
    expectTypeOf<StageRow<Ticket, S>>().toEqualTypeOf<{
      status: string
      day: string
      n: number
      lastClosed: number | null
      countDistinct_points_status: number
    }>()
  })

  it('infers the outer row through the inner columns', () => {
    const rows = nested({
      filter: { status: { $ne: 'closed' } },
      controls: {
        $from: {
          $groupBy: ['status', 'day'],
          $select: [
            { $bucket: 'day', $field: 'openedAt', $as: 'day' },
            { $fn: 'count', $field: '*', $as: 'n' },
            { $fn: 'count', $field: '*', $as: 'big', $where: { points: { $gt: 5 } } },
            { $fn: 'min', $field: 'openedAt', $as: 'firstAt' },
          ],
        },
        $groupBy: ['status', 'month'],
        $select: [
          'status',
          { $bucket: 'month', $field: 'firstAt', $as: 'month' },
          { $fn: 'avg', $field: 'n', $as: 'avgDaily' },
          { $fn: 'max', $field: 'day', $as: 'lastDay' },
          { $fn: 'count', $field: '*', $as: 'busyDays', $where: { big: { $gt: 0 } } },
          { $fn: 'countDistinct', $field: ['status', 'day'], $as: 'pairs' },
          { $fn: 'sum', $expr: { $op: '*', $args: ['n', 2] }, $as: 'twice', $where: { n: { $gt: 1 } } },
        ],
        $rowOrder: { day: 1 },
        $sort: { avgDaily: -1 },
        $limit: 10,
      },
    })
    expectTypeOf(rows[0].status).toEqualTypeOf<string>()
    expectTypeOf(rows[0].month).toEqualTypeOf<string>()
    expectTypeOf(rows[0].avgDaily).toEqualTypeOf<number>()
    expectTypeOf(rows[0].lastDay).toEqualTypeOf<string>()
    expectTypeOf(rows[0].busyDays).toEqualTypeOf<number>()
    expectTypeOf(rows[0].pairs).toEqualTypeOf<number>()
    expectTypeOf(rows[0].twice).toEqualTypeOf<number | null>()
  })

  it('ValidNested: an inner $groupBy entry must be a dimension or an inner bucket alias', () => {
    nested({
      controls: {
        $from: {
          // @ts-expect-error — 'stauts' is neither a dimension nor a bucket alias
          $groupBy: ['stauts'],
          $select: [{ $fn: 'count', $field: '*', $as: 'n' }],
        },
        $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
      },
    })
  })

  it('ValidNested: outer names are inner columns only', () => {
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — 'points' is a table field, not an inner column
        $groupBy: ['points'],
        $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — a plain outer entry must be an inner column
        $select: ['points'],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — the aggregate's field must be an inner column
        $select: [{ $fn: 'max', $field: 'openedAt', $as: 'm' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — every field of a list must be an inner column
        $select: [{ $fn: 'countDistinct', $field: ['status', 'points'], $as: 'm' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — $where keys are inner columns at the outer level
        $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { $or: [{ n: 1 }, { points: 2 }] } }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        $select: [{ $fn: 'count', $field: '*', $as: 'c' }],
        // @ts-expect-error — $rowOrder keys are inner columns
        $rowOrder: { openedAt: 1 },
      },
    })
  })

  it('ValidNested: sum / avg / expression operands must be numeric inner columns', () => {
    nested({
      controls: {
        $from: { $groupBy: ['status', 'day'], $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — 'status' is a string column
        $select: [{ $fn: 'sum', $field: 'status', $as: 's' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status', 'day'], $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — 'day' is a bucket label
        $select: [{ $fn: 'avg', $expr: { $op: '+', $args: ['n', 'day'] }, $as: 's' }],
      },
    })
    nested({ controls: { $from: { $groupBy: ['status', 'day'], $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $fn: 'count', $field: '*', $as: 'n' }] }, $select: [{ $fn: 'sum', $field: 'n', $as: 's' }, { $fn: 'min', $field: 'day', $as: 'd' }] } })
  })

  it('AggregateStage rejects controls that are not valid inside $from, and a second level', () => {
    const sorted: AggregateStage<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — no $sort inside $from
      $sort: { status: 1 },
    }
    const deeper: AggregateStage<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — depth is fixed at two
      $from: { $groupBy: ['status'] },
    }
    expectTypeOf(sorted).toExtend<object>()
    expectTypeOf(deeper).toExtend<object>()
    nested({
      controls: {
        // @ts-expect-error — depth is fixed at two (also through the generic signature)
        $from: { $groupBy: ['status'], $from: { $groupBy: ['points'] } },
        $select: [{ $fn: 'count', $field: '*', $as: 'c' }],
      },
    })
  })

  it('NestedAggregateControls: $from required, outer $groupBy optional, pass-through only untyped', () => {
    const c: NestedAggregateControls<Ticket> = {
      $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
      $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
    }
    expectTypeOf(c).toExtend<object>()
    const typedExtra: NestedAggregateControls<Ticket> = {
      $from: { $groupBy: ['status'] },
      // @ts-expect-error — typed controls are closed to the known keywords
      $search: 'text',
    }
    const untyped: NestedAggregateControls = { $from: { $groupBy: ['g'] }, $search: 'text' }
    expectTypeOf(typedExtra).toExtend<object>()
    expectTypeOf(untyped).toExtend<object>()
    // @ts-expect-error — $from is required
    const noFrom: NestedAggregateControls<Ticket> = { $select: [] }
    expectTypeOf(noFrom).toExtend<object>()
  })
})

// ── `long` fields, numeric `$expr` operands, two-level exact sums ──

/** A decimal and a 64-bit integer, both kept as their text and marked as exact numbers. */
type decimal = string & ExactNumeric
type long = string & ExactNumeric

interface Sale {
  region: string
  total: decimal
  views: long
  /** a nullable long */
  refund: long | null
  qty: number
  price: number
  /** a timestamp: a plain number to the types */
  soldAt: number
}

/** A long with a marker of its own: a type `toEqualTypeOf` tells apart from decimal text. */
type int64 = long & { readonly __int64?: true }

interface Counter {
  region: string
  views: int64
  refund: int64 | null
}

/** A table with no number field: a uuid id, a decimal and a long. */
interface Ledger {
  id: string
  amount: decimal
  fee: long
}

declare function aggregateSales<const Q extends AggregateQuery<Sale>>(
  q: Q & ValidGroupBy<Sale, Q> & ValidControls<AggregateControls<Sale>, Q>,
): Q['controls']['$select'] extends readonly (string | object)[]
  ? AggregateResult<Sale, NonNullable<Q['controls']['$select']>, Q['controls']['$groupBy']>[]
  : never

declare function nestedSales<const Q extends NestedAggregateQuery<Sale>>(
  q: Q & ValidNested<Sale, Q> & ValidControls<NestedAggregateControls<Sale>, Q>,
): NestedAggregateResult<Sale, Q>[]

describe('AggregateResult over a long field', () => {
  type Row = AggregateResult<
    Sale,
    [
      { $fn: 'sum'; $field: 'views'; $as: 's' },
      { $fn: 'avg'; $field: 'views'; $as: 'a' },
      { $fn: 'min'; $field: 'views'; $as: 'lo' },
      { $fn: 'max'; $field: 'views'; $as: 'hi' },
      { $fn: 'sum'; $field: 'refund'; $as: 'r' },
      { $fn: 'first'; $field: 'refund'; $as: 'f' },
      { $fn: 'count'; $field: 'views'; $as: 'n' },
      { $fn: 'countDistinct'; $field: 'views'; $as: 'nd' },
    ]
  >

  // Why: a long is exact text on every adapter, so its sum / min / max / first read back as text,
  // the rule decimals follow; typing them `number` would invite `a + b` concatenation.
  it('sum / min / max / first keep the long type, nullable included', () => {
    expectTypeOf<Row['s']>().toEqualTypeOf<long>()
    expectTypeOf<Row['lo']>().toEqualTypeOf<long>()
    expectTypeOf<Row['hi']>().toEqualTypeOf<long>()
    expectTypeOf<Row['r']>().toEqualTypeOf<long | null>()
    expectTypeOf<Row['f']>().toEqualTypeOf<long | null>()
  })

  // Why: the mean of integers is no integer, and every runtime answers an avg of a long as decimal
  // text, but the declared type was the field's own (`long`). `DecimalText` names what the value
  // is, in the declared type and on hover; it does not stop integer use: atscript's `long` and
  // `decimal` are the same structural type as `DecimalText`, which also fits a branded long, so
  // `BigInt(row.a)` still compiles. `Counter` holds a long with a marker of its own, so this test
  // can tell the field's type from `DecimalText`; it is the one test that pins the `DecimalText` part.
  it('types avg of a long as decimal text, nullable as the field; sum stays the long', () => {
    type R = AggregateResult<
      Counter,
      [
        { $fn: 'avg'; $field: 'views'; $as: 'a' },
        { $fn: 'avg'; $field: 'refund'; $as: 'r' },
        { $fn: 'sum'; $field: 'views'; $as: 's' },
        { $fn: 'sum'; $field: 'refund'; $as: 'sr' },
      ]
    >
    expectTypeOf<R['a']>().toEqualTypeOf<DecimalText>()
    expectTypeOf<R['r']>().toEqualTypeOf<DecimalText | null>()
    expectTypeOf<R['s']>().toEqualTypeOf<int64>()
    expectTypeOf<R['sr']>().toEqualTypeOf<int64 | null>()
    type Inner = StageRow<Counter, { $groupBy: ['region']; $select: [{ $fn: 'avg'; $field: 'views'; $as: 'a' }] }>
    expectTypeOf<Inner['a']>().toEqualTypeOf<DecimalText>()
  })

  // Why: counting a long column is still a count.
  it('count / countDistinct stay numbers', () => {
    expectTypeOf<Row['n']>().toEqualTypeOf<number>()
    expectTypeOf<Row['nd']>().toEqualTypeOf<number>()
  })

  // Why: the same typing must hold through a generic aggregate() signature.
  it('infers through an aggregate() signature, under the default alias too', () => {
    const rows = aggregateSales({
      controls: { $groupBy: ['region'], $select: ['region', { $fn: 'sum', $field: 'views' }, { $fn: 'sum', $field: 'qty', $as: 'units' }] },
    })
    expectTypeOf(rows[0].sum_views).toEqualTypeOf<long>()
    expectTypeOf(rows[0].units).toEqualTypeOf<number>()
  })
})

describe('ungrouped aggregates ($groupBy: [])', () => {
  // Why: an ungrouped aggregate answers one row even over no input rows (an empty table, a filter
  // that matches nothing), and there every aggregate but a count is null; typed non-null,
  // `row.total.toFixed(2)` compiled and threw on an empty table.
  it('sum / avg / min / max / first / last of a non-null field are nullable; count / countDistinct stay numbers', () => {
    const rows = aggregate({
      controls: {
        $groupBy: [],
        $select: [
          { $fn: 'sum', $field: 'points', $as: 'total' },
          { $fn: 'avg', $field: 'points', $as: 'mean' },
          { $fn: 'min', $field: 'points', $as: 'lo' },
          { $fn: 'max', $field: 'openedAt', $as: 'hi' },
          { $fn: 'first', $field: 'status', $as: 'f' },
          { $fn: 'last', $field: 'closedAt', $as: 'l' },
          { $fn: 'count', $field: '*', $as: 'n' },
          { $fn: 'countDistinct', $field: 'status', $as: 'nd' },
        ],
        $rowOrder: { openedAt: 1 },
      },
    })
    expectTypeOf(rows[0].total).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].mean).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].lo).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].hi).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].f).toEqualTypeOf<string | null>()
    expectTypeOf(rows[0].l).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].n).toEqualTypeOf<number>()
    expectTypeOf(rows[0].nd).toEqualTypeOf<number>()
  })

  // Why: an `as const` query holds a `readonly []`, an empty list in a variable a `never[]`; both
  // are the ungrouped query.
  it('an empty readonly tuple and never[] are ungrouped too', () => {
    type Sel = [{ $fn: 'sum'; $field: 'points'; $as: 'total' }, { $fn: 'count'; $field: '*'; $as: 'n' }]
    expectTypeOf<AggregateResult<Ticket, Sel, readonly []>['total']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel, never[]>['total']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel, never[]>['n']>().toEqualTypeOf<number>()
  })

  // Why: a group holds at least one row, so a grouped sum of a non-null field is never null. A
  // `$groupBy` held in a variable (`string[]`) cannot be told from an empty one; it is typed as
  // grouped, so ordinary grouped code keeps its non-null columns.
  it('grouped stays non-null: a non-empty tuple, string[] and the default', () => {
    const rows = aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'sum', $field: 'points', $as: 'total' }, { $fn: 'min', $field: 'points', $as: 'lo' }],
      },
    })
    expectTypeOf(rows[0].total).toEqualTypeOf<number>()
    expectTypeOf(rows[0].lo).toEqualTypeOf<number>()
    type Sel = [{ $fn: 'sum'; $field: 'points'; $as: 'total' }]
    expectTypeOf<AggregateResult<Ticket, Sel, string[]>['total']>().toEqualTypeOf<number>()
    expectTypeOf<AggregateResult<Ticket, Sel>['total']>().toEqualTypeOf<number>()
  })

  // Why: the decimal text of an avg over a decimal is null over no rows like any other value; the
  // exact sum keeps the field's type, nullable. This test pins the `| null` part only: `decimal`
  // and `DecimalText` are one type, so the `DecimalText` part is pinned by the branded-long test.
  it('types an ungrouped avg of a decimal as DecimalText | null', () => {
    const rows = aggregateSales({
      controls: {
        $groupBy: [],
        $select: [{ $fn: 'avg', $field: 'total', $as: 'avgTotal' }, { $fn: 'sum', $field: 'total', $as: 'sumTotal' }],
      },
    })
    expectTypeOf(rows[0].avgTotal).toEqualTypeOf<DecimalText | null>()
    expectTypeOf(rows[0].sumTotal).toEqualTypeOf<decimal | null>()
  })

  // Why: the outer level of a two-level aggregate without a `$groupBy`, or with an empty one, is
  // one row over all inner rows, and an inner `$having` can leave none: the same rule. The inner
  // level is always grouped (an empty inner `$groupBy` is refused), so its columns stay as typed.
  it('two-level: an ungrouped outer level is nullable, a grouped one is not', () => {
    const noGroupBy = nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'sum', $field: 'points', $as: 't' }] },
        $select: [{ $fn: 'avg', $field: 't', $as: 'avgT' }, { $fn: 'max', $field: 't', $as: 'top' }, { $fn: 'count', $field: '*', $as: 'groups' }],
      },
    })
    expectTypeOf(noGroupBy[0].avgT).toEqualTypeOf<number | null>()
    expectTypeOf(noGroupBy[0].top).toEqualTypeOf<number | null>()
    expectTypeOf(noGroupBy[0].groups).toEqualTypeOf<number>()
    const empty = nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'sum', $field: 'points', $as: 't' }] },
        $groupBy: [],
        $select: [{ $fn: 'sum', $field: 't', $as: 's' }],
      },
    })
    expectTypeOf(empty[0].s).toEqualTypeOf<number | null>()
    const grouped = nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'sum', $field: 'points', $as: 't' }] },
        $groupBy: ['status'],
        $select: ['status', { $fn: 'avg', $field: 't', $as: 'avgT' }],
      },
    })
    expectTypeOf(grouped[0].avgT).toEqualTypeOf<number>()
  })

  // Why: the inner level of a two-level aggregate is always grouped; an empty inner `$groupBy`
  // compiled and was refused only at run time (`AGG_NESTED_UNGROUPED`).
  it('two-level: an empty inner $groupBy does not compile', () => {
    nested({
      controls: {
        $from: {
          // @ts-expect-error — the inner level needs at least one $groupBy entry
          $groupBy: [],
          $select: [{ $fn: 'count', $field: '*', $as: 'n' }],
        },
        $select: [{ $fn: 'sum', $field: 'n', $as: 's' }],
      },
    })
  })
})

describe('conditional aggregates ($where) are nullable', () => {
  // Why: a conditional aggregate reads only the rows its `$where` matches (SQL FILTER), and a group
  // may hold none: its sum / avg / min / max is then null on every adapter, while a count is 0.
  // Typed non-null, a grouped `row.openPoints.toFixed()` compiled and threw.
  it('in a grouped query: sum / avg / min / max with $where are nullable; count / countDistinct stay numbers', () => {
    const open = { status: 'open' }
    const rows = aggregate({
      controls: {
        $groupBy: ['status'],
        $select: [
          'status',
          { $fn: 'sum', $field: 'points', $as: 'openPoints', $where: open },
          { $fn: 'avg', $field: 'points', $as: 'openAvg', $where: open },
          { $fn: 'min', $field: 'points', $as: 'openMin', $where: open },
          { $fn: 'max', $field: 'openedAt', $as: 'lastOpened', $where: { points: { $gt: 5 } } },
          { $fn: 'count', $field: '*', $as: 'openCount', $where: open },
          { $fn: 'countDistinct', $field: 'points', $as: 'openSizes', $where: open },
          { $fn: 'sum', $field: 'points', $as: 'allPoints' },
        ],
      },
    })
    expectTypeOf(rows[0].openPoints).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].openAvg).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].openMin).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].lastOpened).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].openCount).toEqualTypeOf<number>()
    expectTypeOf(rows[0].openSizes).toEqualTypeOf<number>()
    expectTypeOf(rows[0].allPoints).toEqualTypeOf<number>()
  })

  // Why: the decimal text of a conditional avg over a decimal is null for a group with no matching
  // row too. This test pins the `| null` part only: `decimal` and `DecimalText` are one type, so the
  // `DecimalText` part is pinned by the branded-long test.
  it('types a grouped conditional avg of a decimal as DecimalText | null', () => {
    const rows = aggregateSales({
      controls: {
        $groupBy: ['region'],
        $select: ['region', { $fn: 'avg', $field: 'total', $as: 'bigAvg', $where: { qty: { $gt: 10 } } }],
      },
    })
    expectTypeOf(rows[0].bigAvg).toEqualTypeOf<DecimalText | null>()
  })

  // Why: both levels of a two-level aggregate follow the rule: a conditional inner aggregate is a
  // nullable inner column (so an outer max over it is nullable, grouped or not), and a conditional
  // outer aggregate is nullable in a grouped outer level.
  it('two-level: conditional aggregates are nullable at both levels', () => {
    const rows = nested({
      controls: {
        $from: {
          $groupBy: ['status'],
          $select: [
            { $fn: 'sum', $field: 'points', $as: 'bigPoints', $where: { points: { $gt: 5 } } },
            { $fn: 'count', $field: '*', $as: 'n' },
          ],
        },
        $groupBy: ['status'],
        $select: [
          'status',
          { $fn: 'max', $field: 'bigPoints', $as: 'topBig' },
          { $fn: 'sum', $field: 'n', $as: 'busy', $where: { n: { $gt: 1 } } },
        ],
      },
    })
    expectTypeOf(rows[0].topBig).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].busy).toEqualTypeOf<number | null>()
  })

  // Why: a `$where` that may be `undefined` (a condition switched on by a flag, a filter variable
  // that may be unset) is a conditional aggregate whenever it is set; only a `$where` that is
  // always `undefined` is no condition.
  it('a $where that may be undefined is conditional; an always-undefined one is not', () => {
    const onlyOpen = Math.random() > 0.5
    const cond = undefined as FilterExpr<Ticket> | undefined
    const rows = aggregate({
      controls: {
        $groupBy: ['status'],
        $select: [
          'status',
          { $fn: 'sum', $field: 'points', $as: 'flagged', $where: onlyOpen ? { status: 'open' } : undefined },
          { $fn: 'sum', $field: 'points', $as: 'byVar', $where: cond },
          { $fn: 'count', $field: '*', $as: 'n', $where: cond },
          { $fn: 'sum', $field: 'points', $as: 'none', $where: undefined },
        ],
      },
    })
    expectTypeOf(rows[0].flagged).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].byVar).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].n).toEqualTypeOf<number>()
    expectTypeOf(rows[0].none).toEqualTypeOf<number>()
  })
})

describe('typed $expr operands are numeric measures', () => {
  // Why: number measures are the operands the runtime accepts.
  it('accepts number measures, in a node and bare', () => {
    const ok: AggregateControls<Sale> = {
      $groupBy: ['region'],
      $select: [
        { $fn: 'sum', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'revenue' },
        { $fn: 'max', $expr: 'qty', $as: 'most' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Sale>>()
  })

  // Why: the runtime refuses a decimal or long operand (exact text is never a double operand);
  // the types must refuse it at compile time instead of letting it fail with a 400.
  it('refuses a decimal or a long measure as an operand', () => {
    const decimal: AggregateControls<Sale> = {
      $groupBy: ['region'],
      // @ts-expect-error — `total` is a decimal (a string), not an arithmetic operand
      $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['total', 'qty'] }, $as: 'x' }],
    }
    const long: AggregateControls<Sale> = {
      $groupBy: ['region'],
      // @ts-expect-error — `views` is a long (a string), not an arithmetic operand
      $select: [{ $fn: 'avg', $expr: 'views', $as: 'x' }],
    }
    expectTypeOf(decimal).toExtend<object>()
    expectTypeOf(long).toExtend<object>()
  })

  // Why: the operand set is the measures `M` narrowed to numbers, not every number field.
  it('stays within the measures given as M', () => {
    const notMeasure: AggregateControls<Sale, 'region', 'total' | 'qty'> = {
      $groupBy: ['region'],
      // @ts-expect-error — `price` is a number but not one of the measures
      $select: [{ $fn: 'sum', $expr: 'price', $as: 'x' }],
    }
    expectTypeOf(notMeasure).toExtend<object>()
  })

  // Why: the inner level of a two-level aggregate and a generic aggregate() signature use the same rule.
  it('applies inside $from and through an aggregate() signature', () => {
    const stage: AggregateStage<Sale> = {
      $groupBy: ['region'],
      // @ts-expect-error — `total` is not an arithmetic operand inside $from either
      $select: [{ $fn: 'sum', $expr: 'total', $as: 'x' }],
    }
    expectTypeOf(stage).toExtend<object>()
    // @ts-expect-error — `views` is a long
    aggregateSales({ controls: { $groupBy: ['region'], $select: [{ $fn: 'sum', $expr: { $op: '+', $args: ['views', 1] }, $as: 'x' }] } })
    const rows = aggregateSales({ controls: { $groupBy: ['region'], $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'rev' }] } })
    expectTypeOf(rows[0].rev).toEqualTypeOf<number | null>()
  })

  // Why: a plain `sum` of a decimal / long is exact and allowed; only arithmetic is refused.
  it('keeps plain aggregates over decimal and long measures', () => {
    const ok: AggregateControls<Sale> = {
      $groupBy: ['region'],
      $select: [{ $fn: 'sum', $field: 'total' }, { $fn: 'avg', $field: 'views' }, { $fn: 'max', $field: 'refund' }],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Sale>>()
  })

  // Why: untyped controls cannot tell the kinds apart, so they stay open (the runtime decides);
  // a timestamp is a plain number to the types, so its runtime refusal stays a documented limitation.
  it('stays open for untyped controls and for timestamps', () => {
    const loose: AggregateControls = { $groupBy: ['g'], $select: [{ $fn: 'sum', $expr: 'anything', $as: 'x' }] }
    const anyTable: AggregateStage<any> = { $groupBy: ['g'], $select: [{ $fn: 'sum', $expr: 'anything', $as: 'x' }] }
    const stamp: AggregateControls<Sale> = { $groupBy: ['region'], $select: [{ $fn: 'max', $expr: 'soldAt', $as: 'x' }] }
    expectTypeOf(loose).toExtend<AggregateControls>()
    expectTypeOf(anyTable).toExtend<AggregateStage<any>>()
    expectTypeOf(stamp).toExtend<AggregateControls<Sale>>()
  })

  // Why: a typed table with no number field (a uuid id, decimal / long amounts) has no operand
  // to offer; only an untyped table falls back to any name.
  it('allows only number literals for a typed table with no number field', () => {
    const decimal: AggregateControls<Ledger> = {
      $groupBy: ['id'],
      // @ts-expect-error — `amount` is a decimal, and the table has no number operand
      $select: [{ $fn: 'sum', $expr: 'amount', $as: 'x' }],
    }
    const inner: AggregateStage<Ledger> = {
      $groupBy: ['id'],
      // @ts-expect-error — `fee` is a long, inside $from as well
      $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['fee', 2] }, $as: 'x' }],
    }
    const literal: AggregateControls<Ledger> = {
      $groupBy: ['id'],
      $select: [{ $fn: 'sum', $expr: { $op: '*', $args: [2, 3] }, $as: 'x' }, { $fn: 'sum', $field: 'amount' }],
    }
    expectTypeOf(decimal).toExtend<object>()
    expectTypeOf(inner).toExtend<object>()
    expectTypeOf(literal).toExtend<AggregateControls<Ledger>>()
  })
})

describe('two-level: an inner sum / avg of a decimal or long is no number', () => {
  // Why: summing or averaging an exact sum again, or doing arithmetic on it, would run
  // through doubles; the runtime refuses it too (`AGG_NESTED_NOT_NUMERIC`).
  it('refuses an outer sum / avg / expression over it', () => {
    nestedSales({
      controls: {
        $from: { $groupBy: ['region'], $select: [{ $fn: 'sum', $field: 'total', $as: 'revenue' }] },
        // @ts-expect-error — `revenue` is a sum of a decimal: a string column
        $select: [{ $fn: 'sum', $field: 'revenue', $as: 'x' }],
      },
    })
    nestedSales({
      controls: {
        $from: { $groupBy: ['region'], $select: [{ $fn: 'avg', $field: 'views', $as: 'avgViews' }] },
        // @ts-expect-error — `avgViews` is an avg of a long: a string column
        $select: [{ $fn: 'avg', $field: 'avgViews', $as: 'x' }],
      },
    })
    nestedSales({
      controls: {
        $from: { $groupBy: ['region'], $select: [{ $fn: 'sum', $field: 'views', $as: 'v' }] },
        // @ts-expect-error — an expression operand must be a numeric column
        $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['v', 2] }, $as: 'x' }],
      },
    })
  })

  // Why: only arithmetic over the exact column is refused; a sum of a number field stays numeric,
  // and max / countDistinct read any column (typed as the inner column).
  it('accepts a sum of a number column and non-arithmetic reads of the exact one', () => {
    const rows = nestedSales({
      controls: {
        $from: {
          $groupBy: ['region'],
          $select: [
            { $fn: 'sum', $field: 'total', $as: 'revenue' },
            { $fn: 'avg', $field: 'views', $as: 'avgViews' },
            { $fn: 'sum', $field: 'qty', $as: 'units' },
          ],
        },
        $select: [
          { $fn: 'sum', $field: 'units', $as: 'u' },
          { $fn: 'max', $field: 'revenue', $as: 'top' },
          { $fn: 'countDistinct', $field: 'avgViews', $as: 'd' },
        ],
      },
    })
    // the outer level has no `$groupBy`: ungrouped, so `sum` / `max` are nullable
    expectTypeOf(rows[0].u).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].top).toEqualTypeOf<decimal | null>()
    expectTypeOf(rows[0].d).toEqualTypeOf<number>()
  })
})

// ── closed typed controls, `sum` / `avg` field types ──

interface OwnerTeamT {
  __ownProps: { id: string; title: string }
  __navProps: {}
}
interface OwnerT {
  __ownProps: { id: string; name: string }
  __navProps: { team?: OwnerTeamT | null }
}
declare function findPlain<const Q extends Uniquery<Ticket>>(q: Q): void
declare function findWithNav<const Q extends Uniquery<Ticket, { owner?: OwnerT | null }>>(q: Q): void

describe('typed controls are closed to the known keywords', () => {
  // Why: every keyword a typed query names must still compile after the closing.
  it('accepts every known keyword', () => {
    const read: UniqueryControls<Ticket> = {
      $sort: { points: -1 },
      $nulls: { closedAt: 'last' },
      $skip: 10,
      $limit: 5,
      $count: true,
      $select: ['status', 'points'],
      $groupBy: ['status'],
      $rowOrder: { openedAt: 1 },
      $having: { n: { $gt: 1 } },
      $with: ['anything'],
    }
    const agg: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
      $having: { n: { $gt: 1 } },
      $sort: { n: -1 },
      $rowOrder: { openedAt: 1 },
      $nulls: { n: 'last' },
      $skip: 0,
      $limit: 10,
      $count: true,
    }
    expectTypeOf(read).toExtend<UniqueryControls<Ticket>>()
    expectTypeOf(agg).toExtend<AggregateControls<Ticket>>()
  })

  // Why: a misspelled keyword used to pass through the `$`-keyword index signature unnoticed.
  it('rejects a misspelled keyword, alone or next to known ones', () => {
    // @ts-expect-error — '$sortt' is not a control
    const alone: UniqueryControls<Ticket> = { $sortt: { points: 1 } }
    const mixed: Uniquery<Ticket> = {
      controls: {
        $limit: 10,
        // @ts-expect-error — '$sortt' is not a control
        $sortt: { points: 1 },
      },
    }
    const agg: AggregateQuery<Ticket> = {
      controls: {
        $groupBy: ['status'],
        // @ts-expect-error — '$limt' is not a control
        $limt: 10,
      },
    }
    expectTypeOf(alone).toExtend<object>()
    expectTypeOf(mixed).toExtend<object>()
    expectTypeOf(agg).toExtend<object>()
  })

  // Why: an inferred type argument skips the excess-property check, but every known keyword is
  // optional, so a lone misspelled one shares no key with the typed controls and still fails.
  it('rejects a lone misspelled keyword in a generic signature, in a typed $with entry too', () => {
    // @ts-expect-error — '$sortt' is not a control
    findPlain({ controls: { $sortt: { points: 1 } } })
    // @ts-expect-error — '$limitt' is not a control
    findWithNav({ controls: { $with: [{ name: 'owner', controls: { $limitt: 1 } }] } })
    findPlain({ controls: { $sort: { points: 1 } } })
    findWithNav({ controls: { $with: [{ name: 'owner', controls: { $limit: 1, $sort: { name: 1 } } }] } })
  })

  // Why: extension keywords (a consumer's `$search`, a URL's `$page`) stay on the untyped path,
  // and a typed consumer declares its own in its controls type.
  it('passes any $-keyword through untyped controls; a consumer declares its own', () => {
    const read: UniqueryControls = { $search: 'text', $page: 2 }
    const agg: AggregateControls = { $groupBy: ['g'], $search: 'text' }
    const anyTable: AggregateControls<any> = { $groupBy: ['g'], $search: 'text' }
    const noKeys: Uniquery<{}> = { filter: {}, controls: { $threshold: 0.5 } }
    const own: UniqueryControls<Ticket> & { $search?: string } = { $search: 'text', $limit: 1 }
    expectTypeOf(read).toExtend<UniqueryControls>()
    expectTypeOf(agg).toExtend<AggregateControls>()
    expectTypeOf(anyTable).toExtend<object>()
    expectTypeOf(noKeys).toExtend<object>()
    expectTypeOf(own).toExtend<UniqueryControls<Ticket>>()
  })

  // Why: code that takes untyped controls (a URL builder, an adapter) must accept typed ones,
  // also over a generic entity type.
  it('keeps typed controls assignable to untyped ones', () => {
    expectTypeOf<UniqueryControls<Ticket>>().toExtend<UniqueryControls>()
    expectTypeOf<Uniquery<Ticket>>().toExtend<Uniquery>()
    expectTypeOf<AggregateControls<Ticket>>().toExtend<AggregateControls>()
    expectTypeOf<NestedAggregateControls<Ticket>>().toExtend<NestedAggregateControls>()
    function generic<E>(q: Uniquery<E>): Uniquery {
      return q
    }
    // Generic code adds a known keyword to controls it got.
    function limitOne<E>(q: Uniquery<E>): Uniquery<E> {
      return { ...q, controls: { ...q.controls, $limit: 1 } }
    }
    expectTypeOf(generic<Ticket>).toBeFunction()
    expectTypeOf(limitOne<Ticket>).toBeFunction()
  })
})

declare function find<const Q extends Uniquery<Ticket>>(q: Q & ValidControls<UniqueryControls<Ticket>, Q>): void

describe('ValidControls (generic signatures)', () => {
  // Why: an inferred type argument is not checked for unknown keys, so a closed constraint alone
  // lets `{ $limit, $sortt }` through; the check maps the unknown key to `never`.
  it('rejects a misspelled keyword next to known ones, at that key', () => {
    find({
      controls: {
        $limit: 10,
        // @ts-expect-error — '$sortt' is not a control
        $sortt: { points: 1 },
      },
    })
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status'],
        // @ts-expect-error — '$selct' is not a control
        $selct: ['points'],
      },
    })
  })

  it('accepts known keywords, and a query without controls', () => {
    find({ filter: { status: 'open' }, controls: { $sort: { points: -1 }, $limit: 5, $select: ['status'] } })
    find({ filter: { status: 'open' } })
    expectTypeOf<ValidControls<UniqueryControls<Ticket>, Uniquery<Ticket>>>().toEqualTypeOf<unknown>()
  })

  // Why: controls built at run time (a `Record<string, unknown>`) have no literal keys to check;
  // the check must not map every key to `never`.
  it('passes controls whose keys are not literal', () => {
    const built: Record<string, unknown> = {}
    find({ controls: built })
    expectTypeOf<ValidControls<UniqueryControls<Ticket>, { controls: Record<string, unknown> }>>().toEqualTypeOf<unknown>()
  })

  // Why: a signature over several controls types accepts the keys of any member, not only the shared ones.
  it('counts every member of a union controls type', () => {
    type C = UniqueryControls<Ticket> | AggregateControls<Ticket>
    expectTypeOf<ValidControls<C, { controls: { $with: []; $limit: 1 } }>>().toEqualTypeOf<{
      controls: { $with: []; $limit: 1 }
    }>()
    expectTypeOf<ValidControls<C, { controls: { $groupBy: []; $limt: 1 } }>>().toEqualTypeOf<{
      controls: { $groupBy: []; $limt: never }
    }>()
  })

  // Why: a consumer's own keywords are checked against its own controls type; untyped controls stay open.
  it('follows the controls type given: extension keywords, untyped controls', () => {
    type Own = UniqueryControls<Ticket> & { $search?: string }
    expectTypeOf<ValidControls<Own, { controls: { $search: 'x'; $limit: 1 } }>>().toEqualTypeOf<{
      controls: { $search: 'x'; $limit: 1 }
    }>()
    expectTypeOf<ValidControls<Own, { controls: { $serach: 'x' } }>>().toEqualTypeOf<{ controls: { $serach: never } }>()
    expectTypeOf<ValidControls<UniqueryControls, { controls: { $anything: 1 } }>>().toEqualTypeOf<{
      controls: { $anything: 1 }
    }>()
  })
})

type RelatedNav = { owner?: OwnerT | null; watchers: OwnerT[] }
declare function findRelated<const Q extends Uniquery<Ticket, RelatedNav>>(
  q: Q & ValidControls<UniqueryControls<Ticket, RelatedNav>, Q>,
): void
/** A consumer's own controls type whose `$with` is a readonly list, so an `as const` list fits. */
type ReadonlyWithControls = { $limit?: number; $with?: readonly TypedWithRelation<RelatedNav>[] }
declare function findReadonlyWith<const Q extends { controls?: ReadonlyWithControls }>(
  q: Q & ValidControls<ReadonlyWithControls, Q>,
): void

describe('ValidControls checks the controls of $with entries', () => {
  // Why: the check covered the top-level controls only, so a misspelled keyword next to a valid
  // one in a relation's own controls compiled (the inferred entry is not checked for unknown keys).
  it('rejects a misspelled keyword next to known ones in a typed $with entry', () => {
    findRelated({
      controls: {
        $limit: 10,
        $with: [
          {
            name: 'owner',
            controls: {
              $select: ['name'],
              // @ts-expect-error — '$sortt' is not a control
              $sortt: { name: 1 },
            },
          },
        ],
      },
    })
    findRelated({
      controls: {
        $with: [
          'owner',
          {
            name: 'watchers',
            controls: {
              $limit: 5,
              // @ts-expect-error — '$skp' is not a control
              $skp: 5,
            },
          },
        ],
      },
    })
  })

  // Why: a relation's controls hold a `$with` of their own, typed by the target's relations; the
  // check follows it down, as far as the query nests.
  it('rejects it in a nested relation of a relation', () => {
    findRelated({
      controls: {
        $with: [
          {
            name: 'owner',
            controls: {
              $with: [
                {
                  name: 'team',
                  controls: {
                    $limit: 1,
                    // @ts-expect-error — '$selct' is not a control
                    $selct: ['title'],
                  },
                },
              ],
            },
          },
        ],
      },
    })
  })

  // Why: the check must not refuse what the relation's controls declare, at any depth, beside
  // string entries and entries without controls.
  it('accepts valid nested controls', () => {
    findRelated({
      filter: { status: 'open' },
      controls: {
        $limit: 10,
        $with: [
          'watchers',
          {
            name: 'owner',
            filter: { name: 'x' },
            controls: {
              $select: ['id', 'name'],
              $sort: { name: 1 },
              $with: ['team', { name: 'team', controls: { $select: ['title'], $limit: 1 } }],
            },
          },
          { name: 'watchers' },
        ],
      },
    })
    type C = UniqueryControls<Ticket, RelatedNav>
    expectTypeOf<
      ValidControls<C, { controls: { $with: [{ name: 'owner'; controls: { $limit: 1; $sortt: 1 } }] } }>
    >().toEqualTypeOf<{ controls: { $with: [{ name: 'owner'; controls: { $limit: 1; $sortt: never } }] } }>()
  })

  // Why: a relation's controls built at run time (a `Record<string, unknown>`), or a `$with` list
  // held in a variable, have no literal keys to check; the check must not map them to `never`.
  it('passes nested controls whose keys are not literal', () => {
    const built: Record<string, unknown> = {}
    const relations: TypedWithRelation<RelatedNav>[] = ['owner']
    findRelated({ controls: { $limit: 1, $with: [{ name: 'owner', controls: built }] } })
    findRelated({ controls: { $limit: 1, $with: relations } })
    expectTypeOf<
      ValidControls<UniqueryControls<Ticket, RelatedNav>, { controls: { $with: [{ name: 'owner'; controls: Record<string, unknown> }] } }>
    >().toEqualTypeOf<{ controls: { $with: [{ name: 'owner'; controls: Record<string, unknown> }] } }>()
  })

  // Why: an untyped relation's controls pass any `$`-keyword through, nested ones too.
  it('keeps untyped relations open', () => {
    expectTypeOf<
      ValidControls<UniqueryControls, { controls: { $with: [{ name: 'any'; controls: { $limit: 1; $search: 'x' } }] } }>
    >().toEqualTypeOf<{ controls: { $with: [{ name: 'any'; controls: { $limit: 1; $search: 'x' } }] } }>()
  })

  // Why: a check type holding only an entry's `controls` made a valid entry fail against a controls
  // type whose `$with` is a readonly list: the entry literal met that type alone, and its `name` /
  // `filter` were excess properties. The check keeps the entry's other keys.
  it('works where the controls type declares $with as a readonly list', () => {
    findReadonlyWith({
      controls: { $limit: 1, $with: ['owner', { name: 'owner', filter: { name: 'x' }, controls: { $select: ['name'] } }] },
    })
    findReadonlyWith({
      controls: {
        $with: [
          {
            name: 'owner',
            controls: {
              $limit: 1,
              // @ts-expect-error — '$sortt' is not a control
              $sortt: { name: 1 },
            },
          },
        ],
      },
    })
  })

  // Why: a controls type that declares no `$with` list (`any`, a `Record<string, unknown>`, a
  // relation whose controls are a `Record<string, unknown>` one level down) has no relation
  // controls to check against; the entry check mapped every key of an entry's controls to `never`,
  // so code that compiled before the `$with` check failed.
  it('leaves entries unchecked where the controls type declares no relation controls', () => {
    type Loose = Record<string, unknown>
    type Mine = { $limit?: number; $with?: { name: string; controls?: Record<string, unknown> }[] }
    expectTypeOf<
      ValidControls<Loose, { controls: { $limit: 1; $with: [{ name: 'x'; controls: { $limit: 1 } }] } }>
    >().toEqualTypeOf<{ controls: { $limit: 1; $with: [{ name: 'x'; controls: { $limit: 1 } }] } }>()
    expectTypeOf<
      ValidControls<any, { controls: { $with: [{ name: 'x'; controls: { $limit: 1 } }] } }>
    >().toEqualTypeOf<{ controls: { $with: [{ name: 'x'; controls: { $limit: 1 } }] } }>()
    type Deep = { controls: { $with: [{ name: 'a'; controls: { $limit: 1; $with: [{ name: 'b'; controls: { $limit: 1 } }] } }] } }
    expectTypeOf<ValidControls<Mine, Deep>>().toEqualTypeOf<Deep>()
  })
})

describe('sum / avg over an optional or nullable number field are nullable', () => {
  // Why: a sum / avg skips null and missing values, and a group whose values are all null or
  // missing sums to null on every adapter (SQL semantics); `max` over the same field was already
  // `number | null`, but `sum` / `avg` were typed `number`.
  it('grouped sum / avg over an optional or nullable number field are | null; a non-null field stays number', () => {
    const rows = aggregate({
      controls: {
        $groupBy: ['status'],
        $select: [
          'status',
          { $fn: 'sum', $field: 'reviewedAt', $as: 'sumReviewed' },
          { $fn: 'avg', $field: 'reviewedAt', $as: 'avgReviewed' },
          { $fn: 'sum', $field: 'closedAt', $as: 'sumClosed' },
          { $fn: 'avg', $field: 'closedAt', $as: 'avgClosed' },
          { $fn: 'sum', $field: 'points', $as: 'sumPoints' },
          { $fn: 'avg', $field: 'points', $as: 'avgPoints' },
        ],
      },
    })
    expectTypeOf(rows[0].sumReviewed).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].avgReviewed).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].sumClosed).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].avgClosed).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].sumPoints).toEqualTypeOf<number>()
    expectTypeOf(rows[0].avgPoints).toEqualTypeOf<number>()
  })

  // Why: an inner sum over a nullable field is a nullable inner column, so the outer level reads it
  // as one: its max is nullable, and it stays a numeric operand of an outer sum.
  it('two-level: an inner sum over a nullable field is a nullable inner column', () => {
    const rows = nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'sum', $field: 'reviewedAt', $as: 'r' }] },
        $groupBy: ['status'],
        $select: ['status', { $fn: 'max', $field: 'r', $as: 'topR' }, { $fn: 'sum', $field: 'r', $as: 'sumR' }],
      },
    })
    expectTypeOf(rows[0].topR).toEqualTypeOf<number | null>()
    expectTypeOf(rows[0].sumR).toEqualTypeOf<number | null>()
  })
})

describe('sum / avg take number, decimal and long fields only', () => {
  interface Mixed {
    name: string
    active: boolean
    at: Date
    qty: number
    price?: number | null
    total: decimal
    views: long
    refund: long | null
    raw: any
    meta: unknown
  }

  // Why: numbers sum as numbers, decimals and longs exactly; an untyped field cannot be told apart.
  it('accepts number, decimal, long and untyped fields', () => {
    const ok: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      $select: [
        { $fn: 'sum', $field: 'qty' },
        { $fn: 'avg', $field: 'price' },
        { $fn: 'sum', $field: 'total' },
        { $fn: 'avg', $field: 'views' },
        { $fn: 'sum', $field: 'refund' },
        { $fn: 'sum', $field: 'raw' },
        { $fn: 'avg', $field: 'meta' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Mixed>>()
  })

  // Why: a string, a boolean or a date has no sum; the runtime would fail or answer nonsense.
  it('rejects a string, a boolean and a date field', () => {
    const str: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'name' is a plain string
      $select: [{ $fn: 'sum', $field: 'name' }],
    }
    const bool: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'active' is a boolean
      $select: [{ $fn: 'avg', $field: 'active' }],
    }
    const date: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'at' is a date
      $select: [{ $fn: 'sum', $field: 'at' }],
    }
    expectTypeOf(str).toExtend<object>()
    expectTypeOf(bool).toExtend<object>()
    expectTypeOf(date).toExtend<object>()
  })

  // Why: counting, min and max read any field.
  it('keeps count / min / max open to any field', () => {
    const ok: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      $select: [
        { $fn: 'count', $field: 'name' },
        { $fn: 'min', $field: 'name' },
        { $fn: 'max', $field: 'active' },
        { $fn: 'min', $field: 'at' },
        { $fn: 'max', $field: 'total' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Mixed>>()
  })

  // Why: the inner level of a two-level aggregate and a generic aggregate() signature use the same rule;
  // the measures `M` still bound it.
  it('applies inside $from, through an aggregate() signature, and within the measures', () => {
    const stage: AggregateStage<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'name' is a plain string inside $from as well
      $select: [{ $fn: 'sum', $field: 'name', $as: 's' }],
    }
    // @ts-expect-error — 'region' is a plain string
    aggregateSales({ controls: { $groupBy: ['region'], $select: [{ $fn: 'sum', $field: 'region' }] } })
    const measures: AggregateControls<Mixed, 'name', 'total'> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'qty' holds numbers but is no measure here
      $select: [{ $fn: 'sum', $field: 'qty' }],
    }
    expectTypeOf(stage).toExtend<object>()
    expectTypeOf(measures).toExtend<object>()
  })

  // Why: untyped controls cannot tell field types apart, so they stay open (the runtime decides).
  it('stays open for untyped controls', () => {
    const loose: AggregateControls = { $groupBy: ['g'], $select: [{ $fn: 'sum', $field: 'anything' }] }
    expectTypeOf(loose).toExtend<AggregateControls>()
  })

  // Why: the marker is type-only, so a plain string value still fits a decimal / long field.
  it('keeps a plain string assignable to a marked type, and a plain string unmarked', () => {
    const d: decimal = '12.50'
    expectTypeOf(d).toExtend<string>()
    expectTypeOf<string>().not.toExtend<ExactNumeric>()
  })
})

describe('array fields compare by element', () => {
  // Why (whole block): every runtime consumer applies one rule to an array field — a filter tests
  // its ELEMENTS (containment, MongoDB semantics). `{ tags: 'x' }` matches a row whose array
  // contains 'x'; `{ tags: { $in: ['a', 'b'] } }` one with some element in the list. A whole-array
  // comparand is not supported (a bare list is refused as a field value), so it must not compile.
  interface Doc {
    title: string
    tags: string[]
    labels: readonly string[]
    scores: number[]
    flags: boolean[]
    seenAt: Date[]
    aliases?: string[]
    ids: number[] | null
    point: [number, number]
    matrix: number[][]
  }

  // Why: a bare value is an implicit `$eq`, which on an array field means "contains".
  it('takes an element as the bare value, not the whole array', () => {
    const ok: FilterExpr<Doc> = { tags: 'x', labels: 'y', scores: 3, flags: true, seenAt: new Date() }
    expectTypeOf(ok).toExtend<FilterExpr<Doc>>()
    const bad: FilterExpr<Doc> = {
      // @ts-expect-error — a whole array is no comparand: the runtime tests elements
      tags: ['x'],
    }
    expectTypeOf(bad).toExtend<object>()
  })

  // Why: `$eq` / `$ne` test one element ("contains" / "does not contain"); `$in` / `$nin` test the
  // elements against a list of candidates, so the list holds elements, never lists.
  it('$eq / $ne take an element, $in / $nin a list of elements', () => {
    const ok: FilterExpr<Doc> = {
      tags: { $eq: 'x', $ne: 'y', $in: ['a', 'b'], $nin: ['c'] },
      labels: { $in: ['a'] },
    }
    expectTypeOf(ok).toExtend<FilterExpr<Doc>>()
    expectTypeOf<NonNullable<FieldOpsFor<string[]>['$in']>>().toEqualTypeOf<string[]>()
    const badEq: FilterExpr<Doc> = {
      // @ts-expect-error — $eq compares one element, not the array
      tags: { $eq: ['x'] },
    }
    const badNe: FilterExpr<Doc> = {
      // @ts-expect-error — $ne compares one element, not the array
      tags: { $ne: ['x'] },
    }
    const badIn: FilterExpr<Doc> = {
      // @ts-expect-error — $in lists elements, not arrays
      tags: { $in: [['a', 'b']] },
    }
    const badNin: FilterExpr<Doc> = {
      // @ts-expect-error — $nin lists elements, not arrays
      tags: { $nin: [['a']] },
    }
    expectTypeOf(badEq).toExtend<object>()
    expectTypeOf(badNe).toExtend<object>()
    expectTypeOf(badIn).toExtend<object>()
    expectTypeOf(badNin).toExtend<object>()
  })

  // Why: a range or `$regex` on an array field matches when some element satisfies it, so the
  // scalar rules apply to the element type: range for number / string / Date, `$regex` for string.
  it('range and $regex follow the element type', () => {
    const ok: FilterExpr<Doc> = {
      scores: { $gte: 1, $lt: 10 },
      seenAt: { $gt: new Date(0) },
      tags: { $regex: /^a/, $gt: 'a' },
    }
    expectTypeOf(ok).toExtend<FilterExpr<Doc>>()
    const badRegex: FilterExpr<Doc> = {
      // @ts-expect-error — $regex needs string elements
      scores: { $regex: '1' },
    }
    const badRangeValue: FilterExpr<Doc> = {
      // @ts-expect-error — a number element compares with a number
      scores: { $gt: 'x' },
    }
    const badRange: FilterExpr<Doc> = {
      // @ts-expect-error — boolean elements have no order
      flags: { $gt: true },
    }
    expectTypeOf(badRegex).toExtend<object>()
    expectTypeOf(badRangeValue).toExtend<object>()
    expectTypeOf(badRange).toExtend<object>()
  })

  // Why: `$size` compares the array's length (`{ ids: { $size: 0 } }`: an empty list), on any array
  // field — readonly, optional and nullable ones included.
  it('$size takes a number on an array field, optional and nullable ones too', () => {
    const ok: FilterExpr<Doc> = {
      tags: { $size: 0 },
      labels: { $size: 2 },
      aliases: { $size: 1 },
      ids: { $size: 0, $exists: true },
    }
    expectTypeOf(ok).toExtend<FilterExpr<Doc>>()
    expectTypeOf<NonNullable<FieldOpsFor<number[] | null>['$size']>>().toEqualTypeOf<number>()
    const badValue: FilterExpr<Doc> = {
      // @ts-expect-error — $size is a length
      tags: { $size: '0' },
    }
    const badNullable: FilterExpr<Doc> = {
      // @ts-expect-error — $size is a length on a nullable array too
      ids: { $size: 'none' },
    }
    expectTypeOf(badValue).toExtend<object>()
    expectTypeOf(badNullable).toExtend<object>()
  })

  // Why: a scalar has no length to test, and a fixed-length tuple's length is part of its type.
  it('refuses $size on a scalar and on a tuple field', () => {
    const badScalar: FilterExpr<Doc> = {
      // @ts-expect-error — a string field is no array
      title: { $size: 1 },
    }
    const badTuple: FilterExpr<Doc> = {
      // @ts-expect-error — a tuple is compared as a whole, without $size
      point: { $size: 2 },
    }
    expectTypeOf(badScalar).toExtend<object>()
    expectTypeOf(badTuple).toExtend<object>()
  })

  // Why: a null comparand matches a missing or null field (or a null element), so the element of
  // a nullable / optional array field is nullable too; a missing or null array has no elements.
  it('a nullable or optional array field compares as a nullable element', () => {
    const ok: FilterExpr<Doc> = {
      ids: null,
      aliases: { $in: ['a'], $ne: 'b' },
    }
    const okNull: FilterExpr<Doc> = { ids: { $in: [1, null], $eq: null } }
    expectTypeOf(ok).toExtend<FilterExpr<Doc>>()
    expectTypeOf(okNull).toExtend<FilterExpr<Doc>>()
    expectTypeOf<NonNullable<FieldOpsFor<number[] | null>['$eq']>>().toEqualTypeOf<number>()
    expectTypeOf<FieldOpsFor<number[] | null>['$eq']>().toEqualTypeOf<number | null | undefined>()
    expectTypeOf<FieldOpsFor<string[] | undefined>['$eq']>().toEqualTypeOf<string | undefined>()
    const badNullable: FilterExpr<Doc> = {
      // @ts-expect-error — a whole array is no comparand on a nullable field either
      ids: [1, 2],
    }
    const badOptional: FilterExpr<Doc> = {
      // @ts-expect-error — nor on an optional one
      aliases: { $in: [['a']] },
    }
    expectTypeOf(badNullable).toExtend<object>()
    expectTypeOf(badOptional).toExtend<object>()
  })

  // Why: only a variable-length array tests containment; a fixed-length tuple (a coordinate pair)
  // keeps comparing as a whole value — through `$eq` / `$in`, since a bare list is read as an
  // operator map at runtime (`filterShapeProblem` rejects it).
  it('keeps a fixed-length tuple field compared as a whole', () => {
    const okOps: FilterExpr<Doc> = { point: { $eq: [1, 2], $in: [[0, 0]] } }
    const bareList: FilterExpr<Doc> = {
      // @ts-expect-error — a bare list is not a filter value
      point: [1, 2],
    }
    expectTypeOf(bareList).toExtend<object>()
    // A nested array: its element is itself a list, compared through `$eq` / `$in` only.
    const okRow: FilterExpr<Doc> = { matrix: { $eq: [1, 2], $size: 3 } }
    const bareRow: FilterExpr<Doc> = {
      // @ts-expect-error — a bare list is not a filter value
      matrix: [1, 2],
    }
    expectTypeOf(okRow).toExtend<FilterExpr<Doc>>()
    expectTypeOf(bareRow).toExtend<object>()
    expectTypeOf(okOps).toExtend<FilterExpr<Doc>>()
    expectTypeOf<keyof FieldOpsFor<[number, number]>>().toEqualTypeOf<'$eq' | '$ne' | '$in' | '$nin' | '$exists'>()
    expectTypeOf<FieldOpsFor<[number, number]>['$eq']>().toEqualTypeOf<[number, number] | undefined>()
    expectTypeOf<FieldOpsFor<[number, number]>['$in']>().toEqualTypeOf<[number, number][] | undefined>()
    const bad: FilterExpr<Doc> = {
      // @ts-expect-error — a tuple is not compared by element
      point: 1,
    }
    expectTypeOf(bad).toExtend<object>()
  })

  // Why: an untyped field may hold an array, so `$size` is open there; its values stay unchecked
  // as before (the runtime shape check refuses a bare list).
  it('untyped filters and FieldOps accept $size; values stay open', () => {
    const loose: FilterExpr = { ids: { $size: 0 }, tags: 'x', any: ['a'], 'a.b': { $in: [['x']] } }
    const ops: FieldOps = { $size: 0, $in: ['a', 1] }
    expectTypeOf(loose).toExtend<FilterExpr>()
    expectTypeOf(ops).toExtend<FieldOps>()
    expectTypeOf<NonNullable<FieldOpsFor<unknown>['$size']>>().toEqualTypeOf<number>()
    expectTypeOf<'$size'>().toExtend<ComparisonOp>()
    expectTypeOf<'$size'>().toExtend<InsightOp>()
  })

  // Why: logical branches type their children like a top-level leaf.
  it('types array fields by element inside $and / $or / $not', () => {
    const ok: FilterExpr<Doc> = {
      $and: [{ tags: 'x' }, { $or: [{ scores: { $gt: 5 } }, { $not: { ids: { $size: 0 } } }] }],
    }
    expectTypeOf(ok).toExtend<FilterExpr<Doc>>()
    const bad: FilterExpr<Doc> = {
      $not: {
        // @ts-expect-error — a whole array is no comparand inside a branch either
        tags: ['x'],
      },
    }
    expectTypeOf(bad).toExtend<object>()
  })
})
