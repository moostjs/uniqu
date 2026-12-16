/**
 * Scalar value types supported in filter expressions.
 *
 * `Date` is included for direct code usage (e.g. `{ createdAt: { $gt: new Date() } }`).
 * The URL parser produces ISO strings, not `Date` instances.
 * Adapters are responsible for handling both: convert `Date` to their native format
 * (e.g. `.toISOString()` for SQL params, native `Date` for MongoDB).
 */
export type Primitive = string | number | boolean | null | RegExp | Date

/**
 * All comparison operators supported by the filter format. On an array field the
 * value operators test its elements (containment); `$size` compares its length.
 */
export type ComparisonOp =
  | '$eq'
  | '$ne'
  | '$gt'
  | '$gte'
  | '$lt'
  | '$lte'
  | '$in'
  | '$nin'
  | '$regex'
  | '$exists'
  | '$size'

/**
 * What a filter compares a field with: the element of an array field (`E[]` / `readonly E[]`),
 * the field's own type otherwise, a fixed-length tuple included. Distributes over a union, so
 * `string[] | null` compares as `string | null`.
 */
type Comparand<V> = V extends readonly unknown[] ? (number extends V['length'] ? V[number] : V) : V

/**
 * Operators comparing with a value `V`: `$regex` for a string, `$gt/$gte/$lt/$lte` for a
 * number, string or Date.
 */
type ValueOps<V> = { $eq?: V; $ne?: V; $in?: V[]; $nin?: V[]; $exists?: boolean } &
  (V extends string ? { $regex?: RegExp | string } : {}) &
  (V extends number | string | Date ? { $gt?: V; $gte?: V; $lt?: V; $lte?: V } : {})

/**
 * `$size` for an array field (a tuple's `length` is a literal, so not for a fixed-length tuple),
 * nullable or optional ones included, and for an untyped field, which may hold an array.
 */
type SizeOp<V> = unknown extends V
  ? { $size?: number }
  : number extends Extract<V, readonly unknown[]>['length']
    ? { $size?: number }
    : {}

/**
 * Per-field typed operator map for a field of type `V`. An array field (`E[]`, not a
 * fixed-length tuple) compares by element, as the runtime tests containment: `$eq` / `$ne`
 * take an `E`, `$in` / `$nin` an `E[]`, and `$size` the array's length (array and untyped
 * fields only).
 * - `$regex` is only available when the field (or element) type extends `string`
 * - `$gt/$gte/$lt/$lte` are only available when it extends `number | string | Date`
 */
export type FieldOpsFor<V> = ValueOps<Comparand<V>> & SizeOp<V>

/** Untyped operator map: an untyped field holds a primitive or a list of them, so `$size` is open too. */
export type FieldOps = FieldOpsFor<Primitive | Primitive[]>

/** A field can hold a bare primitive (implicit $eq) or an explicit operator map. */
export type FieldValue = Primitive | FieldOps

/** Relational predicate operators: `$some` (a related row matches), `$none` (no related row matches). */
export type RelationOp = '$some' | '$none'

/** Own (non-navigation) props of an entity type (`__ownProps`), or untyped. */
export type OwnOf<E> = [E] extends [{ __ownProps: infer F }] ? F : Record<string, unknown>

/** Navigation props of an entity type (`__navProps`), or none. */
export type NavOf<E> = [E] extends [{ __navProps: infer N extends Record<string, unknown> }] ? N : {}

/**
 * Relational predicate on a navigation field: filters the PARENT rows by the
 * existence of related rows. `E` is the related entity type (array element
 * for to-many relations). Several operators on one key are ANDed.
 *
 * - `{ ticket: { $some: { status: 'open' } } }` — at least one related row matches
 * - `{ ticket: { $none: { status: 'open' } } }` — no related row matches
 * - `$some: {}` / `$none: {}` — has any related row / has none
 *
 * There is no `$every`: write `$none: { $not: F }`.
 */
export type RelationPredicate<E = Record<string, unknown>> = {
  $some?: FilterExpr<OwnOf<E>, NavOf<E>>
  $none?: FilterExpr<OwnOf<E>, NavOf<E>>
}

/**
 * A filter expression is either a comparison leaf or a logical branch.
 * `T` is the entity shape — provides type-safe field names and value types.
 * Defaults to `Record<string, unknown>` (untyped).
 * `Nav` is the entity's navigation props (`__navProps`): each nav key accepts a
 * {@link RelationPredicate} on its target. Defaults to `{}` (no typed nav keys).
 */
export type FilterExpr<T = Record<string, unknown>, Nav extends Record<string, unknown> = {}> =
  | ComparisonNode<T, Nav>
  | LogicalNode<T, Nav>

/**
 * Leaf node: one or more field comparisons.
 * When `T` is typed, only known keys are allowed.
 * When untyped (default), any string key is accepted.
 * An array field takes an element as its bare value (the array contains it), never the
 * whole array; see {@link FieldOpsFor}. A bare value is never a list (a list is read as an
 * operator map): compare a tuple through `$eq` / `$in`.
 * Typed `Nav` keys accept a {@link RelationPredicate}; a wide `Nav`
 * (`Record<string, unknown>`) contributes nothing.
 */
export type ComparisonNode<T = Record<string, unknown>, Nav extends Record<string, unknown> = {}> = {
  [K in keyof T & string]?: Exclude<Comparand<T[K]>, readonly unknown[]> | FieldOpsFor<T[K]>
} & (string extends keyof Nav
  ? {}
  : { [K in keyof Nav & string]?: RelationPredicate<NavTarget<Nav[K]>> })

/**
 * Branch node: logical combination of child expressions.
 * The `never` members allow at most one logical key per object at the type
 * level (`{ $and, $or }` is rejected); comparison fields may still sit
 * alongside it (`{ id: 1, $or: [...] }`). At runtime every member of a node
 * is ANDed, so several logical keys in one object are accepted and combined.
 */
export type LogicalNode<T = Record<string, unknown>, Nav extends Record<string, unknown> = {}> =
  | { $and: FilterExpr<T, Nav>[]; $or?: never; $not?: never }
  | { $or: FilterExpr<T, Nav>[]; $and?: never; $not?: never }
  | { $not: FilterExpr<T, Nav>; $and?: never; $or?: never }

/**
 * Known aggregate function names. Consumers may support additional functions via the (string & {}) escape hatch.
 * `first` / `last` read a representative row of each group, ordered by the query's `$rowOrder`.
 * Runtime list: `AGGREGATE_FNS`; guard: `isAggregateFn`.
 */
export type AggregateFn = 'sum' | 'count' | 'countDistinct' | 'avg' | 'min' | 'max' | 'first' | 'last'

/**
 * A single aggregate function call within $select. Generic params preserve literal types for result inference.
 * `Where` types the `$where` condition (`FilterExpr<T>` in typed controls).
 */
export interface AggregateExpr<
  Fn extends string = AggregateFn | (string & {}),
  Field extends string = string,
  Alias extends string = string,
  Where = FilterExpr,
> {
  /**
   * Function name (sum, count, countDistinct, avg, min, max, first, last, or custom).
   * `countDistinct` counts the distinct non-null values of `$field`; its result is a number.
   */
  $fn: Fn
  /**
   * Field to aggregate. '*' only for count(*).
   * A list of fields only for `countDistinct`: it counts distinct combinations, and a row
   * where any listed field is NULL is not counted (as SQL's `COUNT(DISTINCT a, b)`).
   */
  $field: Field | (Fn extends 'countDistinct' ? readonly Field[] : never)
  /** Alias for the result. Auto-generated by URL parser if omitted; required with `$where`. */
  $as?: Alias
  /**
   * Conditional aggregate: only the rows matching this filter (the query `filter` language)
   * are counted / summed. Requires `$as`.
   */
  $where?: Where
}

/**
 * Closed arithmetic over numbers: a number literal, a name, or an operator node.
 * Binary `+ - * /`, unary `-` (arity 1) and `coalesce` (two or more arguments).
 * Names are field paths in a row-level expression and `$select` aliases or
 * `$groupBy` fields in a group-level one. Text form: {@link parseArith} /
 * {@link formatArith}.
 */
export type ArithExpr<N extends string = string> =
  | number
  | N
  | { $op: '+' | '-' | '*' | '/'; $args: readonly [ArithExpr<N>, ArithExpr<N>] }
  | { $op: '-'; $args: readonly [ArithExpr<N>] }
  | { $op: 'coalesce'; $args: readonly [ArithExpr<N>, ArithExpr<N>, ...ArithExpr<N>[]] }

/**
 * Row-level expression aggregate: `sum` / `avg` / `min` / `max` over a per-row
 * arithmetic expression (`sum(price*qty):revenue`). `$as` is required.
 */
export interface AggregateOfExpr<
  Fn extends 'sum' | 'avg' | 'min' | 'max' = 'sum' | 'avg' | 'min' | 'max',
  N extends string = string,
  Alias extends string = string,
  Where = FilterExpr,
> {
  $fn: Fn
  /** Per-row expression over numeric fields. */
  $expr: ArithExpr<N>
  $as: Alias
  /** Conditional aggregate: only the rows matching this filter are aggregated. */
  $where?: Where
}

/**
 * Group-level expression: arithmetic over the aliases of other numeric `$select`
 * entries or numeric `$groupBy` fields, evaluated after grouping
 * (`expr(est/open):avgEst`). `$as` is required.
 */
export interface SelectArithExpr<Alias extends string = string> {
  /** Never set: an entry with `$fn` is a row-level aggregate ({@link AggregateOfExpr}), typed on its own. */
  $fn?: never
  $expr: ArithExpr
  $as: Alias
}

/**
 * The numeric field names of `T`. Falls back to `string` when `T` is untyped
 * (`Record<string, unknown>`, `any`) or has no numeric field, so it never collapses to `never`.
 */
export type NumericKeys<T> =
  string extends keyof T
    ? string
    : [NumericNames<T>] extends [never]
      ? string
      : NumericNames<T>
/**
 * The names a typed row-level expression may read: the number fields of `T`, none for a typed
 * table without one (number literals only), any name when `T` is untyped.
 */
type ExprOperandKeys<T> = string extends keyof T ? string : NumericNames<T>
type NumericNames<T> = {
  [K in keyof T & string]-?: [NonNullable<T[K]>] extends [number] ? K : never
}[keyof T & string]

/**
 * Marks a string type that holds an exact number, such as a decimal or a 64-bit integer kept as
 * its text: `type decimal = string & ExactNumeric`. A plain string stays assignable to the marked
 * type, and nothing is present at run time. Typed aggregate controls accept `sum` / `avg` over a
 * field of a marked type, as over a number field; a plain `string` field is refused.
 */
export interface ExactNumeric {
  /** Type-only marker, never set. */
  readonly __exactNumeric?: true
}

/**
 * Exact decimal text: the type {@link AggregateResult} gives an `avg` over an {@link ExactNumeric}
 * field, a `long` included (the mean of integers is no integer). A string at run time.
 */
export type DecimalText = string & ExactNumeric

/**
 * Whether `V`, null and undefined aside, is an {@link ExactNumeric} string. The marker is tested
 * behind a `string` gate on purpose: a plain `string` is assignable to `string & ExactNumeric`,
 * and `{}` / `object` to the bare marker.
 */
type IsExactNumeric<V> = [NonNullable<V>] extends [string]
  ? [NonNullable<V>] extends [ExactNumeric]
    ? true
    : false
  : false

/** The fields a typed flat or inner `sum` / `avg` takes: {@link NumericColumns} and {@link ExactNumeric} strings. */
type SummableNames<T> =
  | NumericColumns<T>
  | { [K in keyof T & string]-?: IsExactNumeric<T[K]> extends true ? K : never }[keyof T & string]

/** Calendar units a bucket truncates to. `'hour'` is the local wall-clock hour. */
export type BucketUnit = 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year'

/** First day of a `week` bucket (ISO 8601 default: 'mon'). */
export type WeekStart = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

/**
 * `YYYY-MM-DD`: the local calendar date of the bucket's first day, the same
 * format for every unit but `'hour'`, whose label is the local date and
 * wall-clock hour `YYYY-MM-DDTHH:00`. Wall-clock in the bucket's zone (not an
 * instant). Zero-padded, so a plain string sort is chronological.
 */
export type CalendarBucketLabel = string

/**
 * A calendar bucket over an epoch-ms timestamp field: a derived grouping
 * dimension. Lives in an aggregate query's `$select` and is grouped by its
 * alias in `$groupBy`. Its value is a {@link CalendarBucketLabel}, or `null`
 * when the source is null/missing or outside the supported instant range.
 */
export interface BucketExpr<Field extends string = string, Alias extends string = string> {
  /** Calendar unit to truncate to. */
  $bucket: BucketUnit
  /** Source timestamp field (epoch milliseconds). */
  $field: Field
  /** IANA time zone name; default 'UTC'. */
  $tz?: string
  /** First day of the week. Only with `$bucket: 'week'`; default 'mon'. */
  $weekStart?: WeekStart
  /** Output alias; default `${unit}_${field}` (required when `$field` contains '.'). */
  $as?: Alias
}

/**
 * An aggregate allowed in a typed `AggregateControls.$select`: `count` over a measure or `'*'`,
 * `countDistinct` over one or several dimensions or measures, the rest over a measure.
 * `W` types the `$where` condition of an aggregate. `N` names the operands of a row-level
 * expression (`sum(price*qty)`): the typed controls pass the measures that hold numbers, so a
 * measure held as a string (a decimal, a long) is no operand. `S` names the fields of `sum` /
 * `avg`: the typed controls pass the measures that hold numbers or {@link ExactNumeric} strings.
 */
export type AggregateSelectExpr<
  D extends string = string,
  M extends string = string,
  W = FilterExpr,
  N extends string = M,
  S extends string = M,
> =
  | AggregateExpr<'count', M | '*', string, W>
  | AggregateExpr<'countDistinct', D | M, string, W>
  | AggregateExpr<'sum' | 'avg', S, string, W>
  | AggregateExpr<'min' | 'max', M, string, W>
  | AggregateExpr<'first' | 'last', D | M, string, W>
  | AggregateOfExpr<'sum' | 'avg' | 'min' | 'max', N, string, W>
  | SelectArithExpr

/**
 * A `$select` entry of {@link AggregateControls} and {@link AggregateStage}: expression operands
 * are the measures among {@link ExprOperandKeys}, `sum` / `avg` fields the measures among
 * {@link SummableNames}.
 */
type TypedAggregateSelect<T, D extends string, M extends string> =
  | D
  | AggregateSelectExpr<D, M, FilterExpr<T>, Extract<M, ExprOperandKeys<T>>, Extract<M, SummableNames<T>>>
  | BucketExpr<D>

/**
 * A computed `$select` entry: a row-reducing aggregate, a per-row calendar bucket,
 * an aggregate over an arithmetic expression, or a group-level arithmetic expression.
 */
export type ComputedExpr = AggregateExpr | BucketExpr | AggregateOfExpr | SelectArithExpr

/**
 * Projection definition.
 * - Array form: inclusion list with optional computed columns.
 *   Plain strings select fields; AggregateExpr / BucketExpr objects define computed columns
 *   (buckets are valid only in aggregate queries).
 * - Object form: inclusion/exclusion map (0 or 1 per field). No computed columns in this form.
 */
export type SelectExpr<T = Record<string, unknown>> =
  | ((keyof T & string) | AggregateExpr | BucketExpr<keyof T & string> | AggregateOfExpr<'sum' | 'avg' | 'min' | 'max', ExprOperandKeys<T>> | SelectArithExpr)[]
  | Partial<Record<keyof T & string, 0 | 1>>

/**
 * Where NULL (and missing) values go when ordering by a field: before (`'first'`) or after
 * (`'last'`) every non-null value, whatever the sort direction.
 */
export type NullsPlacement = 'first' | 'last'

/**
 * Any `$`-keyword, for untyped controls only (`T` with a string index, without keys, or `any`).
 * The typed branch is `unknown`, so typed controls are exactly the known keywords: with every
 * keyword optional, a lone misspelled one shares no key with them and fails to compile even where
 * no excess-property check runs (an inferred type argument, a typed `$with` entry in one).
 */
type PassThrough<T> = string extends keyof T
  ? { [key: `$${string}`]: unknown }
  : [keyof T] extends [never]
    ? { [key: `$${string}`]: unknown }
    : unknown

/**
 * Query controls (pagination, projection, sorting, grouping). Generic `T` constrains field names.
 * Typed controls are closed to the keywords below; untyped ones pass any other `$`-keyword through.
 */
export type UniqueryControls<
  T = Record<string, unknown>,
  Nav extends Record<string, unknown> = Record<string, unknown>,
> = TypedUniqueryControls<T, Nav> & PassThrough<T>

/** The known keywords of {@link UniqueryControls}; a typed `T` gets exactly these. */
type TypedUniqueryControls<T, Nav extends Record<string, unknown>> = {
  $sort?: Partial<Record<keyof T & string, 1 | -1>>
  /**
   * Opt-in NULL placement per ordered field, for keys of `$sort` and `$rowOrder`. A field
   * without an entry keeps the backend's default placement. Keys that are not ordered by
   * have no effect; whether to reject them is the consumer's call.
   */
  $nulls?: Partial<Record<keyof T & string, NullsPlacement>>
  $skip?: number
  $limit?: number
  $count?: boolean
  $select?: SelectExpr<T>
  /** Fields (or calendar-bucket aliases from `$select`) to group by for aggregate queries. */
  $groupBy?: ((keyof T & string) | (string & {}))[]
  /** Row order inside each group for `first()` / `last()` aggregates; same shape as `$sort`. */
  $rowOrder?: Partial<Record<keyof T & string, 1 | -1>>
  /** Post-aggregation filter. Operates on aggregate aliases and dimension fields. */
  $having?: FilterExpr
  /** Relations to populate alongside the query. */
  $with?: TypedWithRelation<Nav>[]
}

/**
 * Canonical query representation.
 * When `name` is present this is a nested relation (sub-query inside `$with`).
 * When absent it is the root query.
 */
export interface Uniquery<
  T = Record<string, unknown>,
  Nav extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Relation name. Present only for nested `$with` sub-queries. */
  name?: string
  /** Typed nav keys (`Nav`) accept relational predicates (`$some` / `$none`). */
  filter?: FilterExpr<T, Nav>
  controls?: UniqueryControls<T, Nav>
  /** Pre-computed insights. */
  insights?: UniqueryInsights
}

/**
 * The target of a nav prop: the element of a to-many array (mutable or readonly), without the
 * `null` / `undefined` of an optional or nullable nav prop.
 */
export type NavTarget<T> = T extends ReadonlyArray<infer U> ? U : NonNullable<T>

/**
 * A typed $with relation entry.
 * When Nav is typed (from __navProps), name is constrained to known nav prop keys.
 * Each entry gets its own filter/controls typed to the target entity ({@link NavTarget}).
 * Falls back to untyped WithRelation when Nav has no known keys.
 */
export type TypedWithRelation<Nav extends Record<string, unknown>> =
  [keyof Nav & string] extends [never]
    ? WithRelation | string
    : {
        [K in keyof Nav & string]: {
          name: K
          filter?: FilterExpr<OwnOf<NavTarget<Nav[K]>>, NavOf<NavTarget<Nav[K]>>>
          controls?: UniqueryControls<OwnOf<NavTarget<Nav[K]>>, NavOf<NavTarget<Nav[K]>>>
          insights?: UniqueryInsights
        }
      }[keyof Nav & string] | (keyof Nav & string)

/** Untyped $with relation — used when Nav generic is not provided. */
export type WithRelation = {
  name: string
  filter?: FilterExpr
  controls?: UniqueryControls
  insights?: UniqueryInsights
}

/**
 * Insight operator includes comparison ops, control ops ($-prefixed),
 * and aggregate function names (bare, e.g. 'sum', 'avg').
 */
export type InsightOp = ComparisonOp | RelationOp | '$select' | '$order' | '$with' | '$groupBy' | '$having' | '$bucket' | AggregateFn | (string & {})

/** Map of field names to the set of operators used on that field. */
export type UniqueryInsights = Map<string, Set<InsightOp>>

/**
 * Aggregate query controls. Separate from UniqueryControls: $groupBy is required, $with is forbidden.
 *
 * `$groupBy` entries are dimension fields or calendar-bucket aliases declared in `$select`.
 * The constraint admits any string because TypeScript cannot relate a sibling `$as`
 * literal; use {@link ValidGroupBy} in a signature to restore the narrowing.
 * Typed controls are closed to the keywords below; untyped ones pass any other `$`-keyword through.
 */
export type AggregateControls<
  T = Record<string, unknown>,
  D extends keyof T & string = keyof T & string,
  M extends keyof T & string = keyof T & string,
> = TypedAggregateControls<T, D, M> & PassThrough<T>

/** The known keywords of {@link AggregateControls}; a typed `T` gets exactly these. */
type TypedAggregateControls<T, D extends keyof T & string, M extends keyof T & string> = {
  $groupBy: (D | (string & {}))[]
  $select?: TypedAggregateSelect<T, D, M>[]
  $having?: FilterExpr
  $sort?: Record<string, 1 | -1>
  /** Row order inside each group for `first()` / `last()`; required with them, rejected without. */
  $rowOrder?: Partial<Record<keyof T & string, 1 | -1>>
  /** Opt-in NULL placement per `$sort` / `$rowOrder` key; see {@link UniqueryControls.$nulls}. */
  $nulls?: Record<string, NullsPlacement>
  $skip?: number
  $limit?: number
  $count?: boolean
  /** A query with an inner level is a {@link NestedAggregateQuery}. */
  $from?: never
}

/** Aggregate query — no name (can't nest), no Nav (no $with). */
export interface AggregateQuery<
  T = Record<string, unknown>,
  D extends keyof T & string = keyof T & string,
  M extends keyof T & string = keyof T & string,
> {
  filter?: FilterExpr<T>
  controls: AggregateControls<T, D, M>
  insights?: UniqueryInsights
}

/**
 * Resolve the output alias of a computed `$select` entry (type-level twin of `resolveAlias`).
 * Uses `$as` if provided, otherwise `{fn}_{field}` for aggregates and `{unit}_{field}` for
 * buckets, with `'*'` spelled `star` (`count(*)` → `count_star`).
 */
export type ResolveAlias<A> =
  A extends { $as: infer Alias extends string } ? Alias
  : A extends { $fn: infer Fn extends string; $field: infer F extends string } ? `${Fn}_${F extends '*' ? 'star' : F}`
  : A extends { $fn: infer Fn extends string; $field: infer F extends readonly string[] } ? `${Fn}_${JoinFields<F>}`
  : A extends { $bucket: infer U extends string; $field: infer F extends string } ? `${U}_${F extends '*' ? 'star' : F}`
  : string

/** `['a', 'b']` → `'a_b'`: the default-alias spelling of a field list. `string` for a non-tuple list. */
type JoinFields<F extends readonly string[]> =
  F extends readonly [infer H extends string] ? H
  : F extends readonly [infer H extends string, ...infer R extends readonly string[]] ? `${H}_${JoinFields<R>}`
  : string

/** Aliases of the calendar buckets in a `$select` array type. */
type BucketAliasesOf<Select> = Select extends readonly unknown[]
  ? ResolveAlias<Extract<Select[number], BucketExpr>>
  : never

/**
 * Validation type for aggregate signatures: maps each `$groupBy` entry of `Q` that is
 * neither a dimension (`D`) nor the alias of a calendar bucket in `Q['controls']['$select']`
 * to `never`. Intersect it with the inferred query so a typo fails to compile:
 *
 * ```ts
 * aggregate<const Q extends AggregateQuery<T>>(q: Q & ValidGroupBy<T, Q>): ...
 * ```
 */
export type ValidGroupBy<T, Q, D extends string = keyof T & string> =
  Q extends { controls: { $groupBy: infer G extends readonly unknown[]; $select?: infer S } }
    ? {
        controls: {
          $groupBy: { [K in keyof G]: G[K] extends D | BucketAliasesOf<S> ? G[K] : never }
        }
      }
    : unknown

/**
 * Validation type for aggregate signatures, the `$sort` twin of {@link ValidGroupBy}: maps each
 * `$sort` key of `Q` that is not a column of the result row (a `$groupBy` key or a `$select`
 * field or alias, see {@link StageRow}) to `never`, so a misspelled key fails to compile at that
 * key. Checks a single-level query; `unknown` for a two-level query (`$from`) and when the `$sort`
 * keys are not literal (a `Record<string, …>` variable, a computed key from sort state).
 *
 * ```ts
 * aggregate<const Q extends AggregateQuery<T>>(q: Q & ValidGroupBy<T, Q> & ValidAggSort<T, Q>): ...
 * ```
 */
export type ValidAggSort<T, Q> = Q extends { controls: infer C extends { $sort: object } }
  ? C extends { $from: object }
    ? unknown
    : string extends keyof C['$sort']
      ? unknown
      : { controls: { $sort: { [K in keyof C['$sort']]: K extends keyof StageRow<T, C> ? C['$sort'][K] : never } } }
  : unknown

/**
 * Validation type for generic signatures: maps each control of `Q` that the controls type `C`
 * does not declare to `never`, so a misspelled keyword fails to compile at that key. Typed
 * controls are closed, but a type argument inferred from a literal is not checked for unknown
 * keys (`{ $limit: 10, $sortt: … }` satisfies a closed constraint). `C` is the signature's
 * controls type (a union counts every member's keys); untyped controls accept any `$`-keyword.
 * The controls of each `$with` entry are checked the same way against the controls `C` declares
 * for that relation, at any depth. Controls whose keys are not literal (a `Record<string, unknown>`
 * variable) are not checked, at any level, nor are those of a relation `C` declares no controls for.
 *
 * ```ts
 * find<const Q extends Uniquery<T>>(q: Q & ValidControls<UniqueryControls<T>, Q>): ...
 * ```
 */
export type ValidControls<C, Q> = Q extends { controls: infer X extends object }
  ? string extends keyof X
    ? unknown
    : { controls: CheckControls<C, X> }
  : unknown

type KeysOfUnion<C> = C extends unknown ? keyof C : never

/** The literal controls `X`, each key `C` does not declare mapped to `never`, `$with` entries checked too. */
type CheckControls<C, X> = {
  [K in keyof X]: K extends KeysOfUnion<C> ? (K extends '$with' ? ValidWith<C, X[K]> : X[K]) : never
}

/**
 * A `$with` list `W`: each entry as written, with its literal controls checked against its
 * relation's controls in `C`. The entry keeps its other keys (`name`, `filter`), so an entry
 * literal never trips an excess-property check against this type. A list that passes is `W`
 * itself: the signature intersects the query's `$with` with this type, and two distinct array
 * types intersect member by member, at every call.
 */
type ValidWith<C, W> = SelfIfValid<W, { [I in keyof W]: ValidEntry<C, W[I]> }>

/** `W` when it is assignable to its checked copy `V` (no key mapped to `never`), else `V`. */
type SelfIfValid<W, V> = [W] extends [V] ? W : V

/**
 * An entry `E` with its literal controls checked against its relation's controls. Unchecked when
 * `C` declares no `$with` list or no relation named `E`'s `name` (`any`, a `Record<string, unknown>`,
 * an index signature): there is nothing to check against (a wrong name fails the base constraint).
 */
type ValidEntry<C, E> = E extends { name: infer N; controls: infer X extends object }
  ? string extends keyof X
    ? E
    : RelationControls<C, N> extends infer RC
      ? [RC] extends [never]
        ? E
        : { [P in keyof E]: P extends 'controls' ? CheckControls<RC, X> : E[P] }
      : never
  : E

/** The controls `C`'s `$with` declares for the relation named `N`; `never` without one. */
type RelationControls<C, N> = C extends { $with?: readonly (infer R)[] }
  ? R extends { name: infer RN; controls?: infer RC }
    ? N extends RN
      ? RC
      : never
    : never
  : never

/**
 * A value aggregate over a field of type `V`: a missing value (`undefined`, an optional field)
 * answers `null`, as every adapter answers no value.
 */
type NullForMissing<V> = undefined extends V ? Exclude<V, undefined> | null : V

/** The `avg` of a non-number field of type `V`: {@link DecimalText} when it is {@link ExactNumeric}, nullable as `V`; else `V`. */
type AvgOf<V> = IsExactNumeric<V> extends true ? DecimalText | Extract<V, null | undefined> : V

/**
 * The `sum` / `avg` of a number field of type `V`: `number`, `| null` when `V` admits `null` or
 * `undefined` (a group whose values are all null or missing sums to null). An untyped field
 * (`unknown`, `any`) is trusted as a number, as {@link NumericColumns} trusts it.
 */
type NumberSumOf<V> = unknown extends V ? number
  : null extends V ? number | null
  : undefined extends V ? number | null
  : number

/**
 * The `number | null` members of the expression entries in a `$select` (row-level aggregates over an
 * expression, group-level expressions). `unknown` when there are none, so the intersection carries no
 * empty `{}` member and typed rows compare equal to the written-out row type.
 */
type ExprAliasMembers<Select extends readonly unknown[]> =
  [Extract<Select[number], { $expr: unknown }>] extends [never] ? unknown
  : { [E in Extract<Select[number], { $expr: unknown }> as ResolveAlias<E>]: number | null }

/**
 * Infer the result row type from an aggregate query's $select.
 * Dimension fields preserve their original type from T.
 * Aggregate expressions: min/max/first/last keep the field's type, a missing value (`undefined`,
 * an optional field) answered as `null`; sum / avg over a number field
 * are `number`, `| null` when the field is optional or nullable; sum over a field that is not
 * a number (a decimal or a long, held as a string) keeps the field's type, and avg over an
 * {@link ExactNumeric} one is {@link DecimalText}, nullable as the field (`null`, never `undefined`);
 * others → number.
 * Expression aggregates and group-level expressions: `number | null`.
 * Calendar buckets: {@link CalendarBucketLabel}, `| null` when the source is optional or nullable.
 *
 * `GroupBy` is the query's `$groupBy`. An aggregate other than `count` / `countDistinct` (`0`
 * then) is `| null` when it may read no row: in an ungrouped query (`GroupBy` empty: `[]`,
 * `readonly []`, `never[]`; one row even over no input) and when it has a `$where` that may be
 * set (no row of a group may match). A non-empty tuple, a `string[]` (a list held in a variable)
 * and the default are grouped.
 */
export type AggregateResult<
  T,
  Select extends readonly (string | AggregateExpr | BucketExpr | AggregateOfExpr | SelectArithExpr)[],
  GroupBy extends readonly unknown[] = string[],
> =
  { [K in Extract<Select[number], string> & keyof T]: T[K] }
  & { [A in Extract<Select[number], AggregateExpr> as ResolveAlias<A>]:
      A extends { $fn: 'count' | 'countDistinct' } ? number
      : | (A extends { $fn: 'min' | 'max' | 'first' | 'last'; $field: infer F extends keyof T & string }
          ? NullForMissing<T[F]>
          : A extends { $fn: 'sum' | 'avg'; $field: infer F extends keyof T & string }
            ? F extends NumericColumns<T> ? NumberSumOf<T[F]>
              : NullForMissing<A extends { $fn: 'avg' } ? AvgOf<T[F]> : T[F]>
            : number)
        // inline, not an alias: TypeScript then checks GroupBy once, not once per entry
        | ([GroupBy] extends [readonly never[]] ? null
          : A extends { $where: infer W } ? ([Exclude<W, undefined>] extends [never] ? never : null)
          : never)
    }
  & ExprAliasMembers<Select>
  & { [B in Extract<Select[number], BucketExpr> as ResolveAlias<B>]:
      B extends { $field: infer F extends keyof T & string }
        ? null extends T[F] ? CalendarBucketLabel | null
          : undefined extends T[F] ? CalendarBucketLabel | null
          : CalendarBucketLabel
        : CalendarBucketLabel | null
    }

// ── Two-level aggregates (`controls.$from`) ─────────────────────────────────

/**
 * The inner level of a two-level aggregate (`controls.$from`): a grouped aggregate over the
 * table's rows, filtered by the query's `filter` (and `$search`). Its result rows — the
 * "inner columns": every `$groupBy` key plus every computed `$select` alias — are the rows
 * the outer level aggregates. `$groupBy` is required and non-empty. Only `$groupBy`,
 * `$select`, `$having`, `$rowOrder` and `$nulls` are allowed here; depth is fixed at two.
 */
export interface AggregateStage<
  T = Record<string, unknown>,
  D extends keyof T & string = keyof T & string,
  M extends keyof T & string = keyof T & string,
> {
  $groupBy: (D | (string & {}))[]
  $select?: TypedAggregateSelect<T, D, M>[]
  /** Filter on the inner groups: inner aliases and `$groupBy` keys. */
  $having?: FilterExpr
  /** Row order inside each inner group for `first()` / `last()`. */
  $rowOrder?: Partial<Record<keyof T & string, 1 | -1>>
  /** Opt-in NULL placement per `$rowOrder` key. */
  $nulls?: Record<string, NullsPlacement>
  /** Depth is fixed at two: an inner level has no inner level. */
  $from?: never
  $sort?: never
  $skip?: never
  $limit?: never
  $count?: never
  $with?: never
}

/**
 * Controls of a two-level aggregate. `$from` is the inner level; the root controls are the
 * RESULT level and aggregate the inner rows: every name they read (`$groupBy`, `$select`
 * fields, `$where` keys, `$rowOrder` keys) is an inner column, never a table field. The
 * outer level may group by inner aliases and bucket inner timestamp columns. An absent or
 * empty outer `$groupBy` aggregates all inner rows into one row. `$having` / `$sort` name
 * the outer result (outer `$groupBy` keys and `$select` aliases).
 *
 * Names are typed `string` here (TypeScript cannot relate them to the sibling `$from`); use
 * {@link ValidNested} in a signature to check them against the inner columns.
 * Typed controls are closed to the keywords below; untyped ones pass any other `$`-keyword through.
 */
export type NestedAggregateControls<
  T = Record<string, unknown>,
  D extends keyof T & string = keyof T & string,
  M extends keyof T & string = keyof T & string,
> = TypedNestedAggregateControls<T, D, M> & PassThrough<T>

/** The known keywords of {@link NestedAggregateControls}; a typed `T` gets exactly these. */
type TypedNestedAggregateControls<T, D extends keyof T & string, M extends keyof T & string> = {
  $from: AggregateStage<T, D, M>
  $groupBy?: string[]
  $select?: (string | AggregateSelectExpr | BucketExpr)[]
  $having?: FilterExpr
  $sort?: Record<string, 1 | -1>
  $rowOrder?: Record<string, 1 | -1>
  $nulls?: Record<string, NullsPlacement>
  $skip?: number
  $limit?: number
  $count?: boolean
  $with?: never
}

/** Two-level aggregate query: `filter` narrows the table rows the inner level (`$from`) groups. */
export interface NestedAggregateQuery<
  T = Record<string, unknown>,
  D extends keyof T & string = keyof T & string,
  M extends keyof T & string = keyof T & string,
> {
  filter?: FilterExpr<T>
  controls: NestedAggregateControls<T, D, M>
  insights?: UniqueryInsights
}

type SelectEntry = string | AggregateExpr | BucketExpr | AggregateOfExpr | SelectArithExpr
/** The `$select` array of a controls type, or an empty tuple. */
type SelectOf<C> = C extends { $select: infer S extends readonly SelectEntry[] } ? S : []
/** The `$groupBy` list of a controls type, or an empty tuple: no `$groupBy` is the ungrouped query. */
type GroupByOf<C> = C extends { $groupBy: infer G extends readonly unknown[] } ? G : []
/** Flatten an intersection into one object type. */
type Flatten<X> = { [K in keyof X]: X[K] }

/**
 * The row type of an inner level `S` (an {@link AggregateStage}) over table `T`: every
 * `$groupBy` dimension (typed from `T`, selected or not) plus every `$select` entry, typed
 * as {@link AggregateResult} types them, grouped ({@link ValidNested} rejects an empty inner
 * `$groupBy`).
 */
export type StageRow<T, S> = Flatten<
  AggregateResult<T, SelectOf<S>> &
    (S extends { $groupBy: infer G extends readonly unknown[] }
      ? { [K in Extract<G[number], keyof T & string>]: T[K] }
      : unknown)
>

/**
 * The result row of a two-level aggregate `Q` over table `T`: the outer `$select` over
 * {@link StageRow}. An outer level without `$groupBy` (or with an empty one) is ungrouped, typed
 * as {@link AggregateResult} types it.
 */
export type NestedAggregateResult<T, Q> = Q extends { controls: infer C extends { $from: unknown } }
  ? AggregateResult<StageRow<T, C['$from']>, SelectOf<C>, GroupByOf<C>>
  : never

/**
 * Fields / inner columns whose values are numbers (or untyped): `sum` / `avg` over them is a
 * `number`, and they are the outer-level `sum` / `avg` / arithmetic operands of a two-level
 * aggregate (an exact inner column is not aggregated again). Flat and inner `sum` / `avg` take
 * {@link SummableNames}.
 */
type NumericColumns<Row> = {
  [K in keyof Row & string]-?: unknown extends Row[K] ? K : [NonNullable<Row[K]>] extends [number] ? K : never
}[keyof Row & string]

/** The names an arithmetic expression type reads. */
type ArithNamesOf<E> = E extends string
  ? E
  : E extends { $args: infer A extends readonly unknown[] }
    ? ArithNamesOf<A[number]>
    : never

/** The field names a filter expression type reads (through `$and` / `$or` / `$not`). */
type FilterNamesOf<W> = W extends readonly (infer E)[]
  ? FilterNamesOf<E>
  : W extends object
    ? { [K in keyof W & string]: K extends '$and' | '$or' | '$not' ? FilterNamesOf<W[K]> : K }[keyof W & string]
    : never

/** Whether every key of the entry's `$where` (if any) is an inner column. */
type WhereNamesOk<E, Col extends string> = E extends { $where: infer W }
  ? [Exclude<FilterNamesOf<W>, Col>] extends [never] ? true : false
  : true

/** `E` when every name of the outer `$select` entry `E` is an inner column (`Col`; `Num` for numeric operands), else `never`. */
type CheckOuterEntry<E, Col extends string, Num extends string> =
  E extends string ? (E extends Col ? E : never)
  : WhereNamesOk<E, Col> extends false ? never
  : E extends { $bucket: string; $field: infer F } ? (F extends Col ? E : never)
  : E extends { $fn: 'sum' | 'avg'; $field: infer F } ? (F extends Num ? E : never)
  : E extends { $fn: string; $field: infer F extends readonly string[] } ? (F[number] extends Col ? E : never)
  : E extends { $fn: string; $field: infer F } ? (F extends Col | '*' ? E : never)
  : E extends { $fn: string; $expr: infer X } ? ([Exclude<ArithNamesOf<X>, Num>] extends [never] ? E : never)
  : E

/**
 * Validation type for two-level aggregate signatures, the {@link ValidGroupBy} of a
 * {@link NestedAggregateQuery}: maps to `never` (so the call fails to compile)
 *
 * - an empty inner `$groupBy`, or an inner entry that is neither a dimension (`D`) nor an inner
 *   bucket alias;
 * - an outer `$groupBy` entry that is neither an inner column nor an outer bucket alias;
 * - an outer `$select` entry naming something that is not an inner column (plain entries,
 *   `$field`, field lists, bucket sources, `$where` keys), `sum` / `avg` / an expression over
 *   a non-numeric inner column;
 * - an outer `$rowOrder` key that is not an inner column.
 *
 * ```ts
 * aggregate<const Q extends NestedAggregateQuery<T>>(q: Q & ValidNested<T, Q>): NestedAggregateResult<T, Q>[]
 * ```
 */
export type ValidNested<T, Q, D extends string = keyof T & string> =
  Q extends { controls: infer C extends { $from: unknown } }
    ? {
        controls: ValidStageGroupBy<C['$from'], D> &
          ValidOuter<C, keyof StageRow<T, C['$from']> & string, NumericColumns<StageRow<T, C['$from']>>>
      }
    : unknown

/** The inner `$groupBy`: non-empty (the inner level is always grouped), each entry a dimension or a bucket alias. */
type ValidStageGroupBy<S, D extends string> = S extends { $groupBy: infer G extends readonly unknown[]; $select?: infer Sel }
  ? [G] extends [readonly never[]]
    ? { $from: { $groupBy: [D | BucketAliasesOf<Sel>, ...unknown[]] } }
    : { $from: { $groupBy: { [K in keyof G]: G[K] extends D | BucketAliasesOf<Sel> ? G[K] : never } } }
  : unknown

type ValidOuter<C, Col extends string, Num extends string> = (C extends {
  $groupBy: infer G extends readonly unknown[]
}
  ? { $groupBy: { [K in keyof G]: G[K] extends Col | BucketAliasesOf<SelectOf<C>> ? G[K] : never } }
  : unknown) &
  (C extends { $select: infer S extends readonly unknown[] }
    ? { $select: { [K in keyof S]: CheckOuterEntry<S[K], Col, Num> } }
    : unknown) &
  (C extends { $rowOrder: infer R } ? { $rowOrder: { [K in keyof R]: K extends Col ? R[K] : never } } : unknown)
