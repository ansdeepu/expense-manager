"use client";

import React, { useState, useMemo, useEffect } from "react";
import type { Account, Transaction, Category, Loan } from "@/lib/data";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronRight as ChevronRightSmall,
  CalendarRange,
  TrendingDown,
  TrendingUp,
  Layers,
} from "lucide-react";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachMonthOfInterval,
  isValid,
  isWithinInterval,
} from "date-fns";
import { cn } from "@/lib/utils";

const formatCurrency = (amount: number) => {
  let val = amount;
  if (Object.is(val, -0) || isNaN(val)) val = 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(val);
};

interface PeriodComparisonViewProps {
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  loans: Loan[];
  defaultYear?: number;
}

interface SubcategoryRowData {
  name: string;
  monthValues: number[];
  total: number;
}

interface CategoryRowData {
  categoryName: string;
  order: number;
  monthValues: number[];
  total: number;
  subcategories: SubcategoryRowData[];
}

interface MatrixData {
  rows: CategoryRowData[];
  monthTotals: number[];
  grandTotal: number;
}

export function PeriodComparisonView({
  transactions = [],
  categories = [],
  accounts = [],
  loans = [],
  defaultYear,
}: PeriodComparisonViewProps) {
  const primaryAccount = useMemo(
    () => accounts.find((a) => a && a.isPrimary),
    [accounts]
  );

  const selectableAccounts = useMemo(
    () => accounts.filter((a) => a && a.type !== "card"),
    [accounts]
  );

  const creditCardIds = useMemo(
    () =>
      new Set(accounts.filter((a) => a && a.type === "card").map((a) => a.id)),
    [accounts]
  );

  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    primaryAccount?.id || selectableAccounts[0]?.id || ""
  );

  useEffect(() => {
    if (
      (!selectedAccountId ||
        !selectableAccounts.some((a) => a.id === selectedAccountId)) &&
      (primaryAccount?.id || selectableAccounts[0]?.id)
    ) {
      setSelectedAccountId(primaryAccount?.id || selectableAccounts[0]?.id || "");
    }
  }, [primaryAccount, selectableAccounts, selectedAccountId]);

  const initialYear = defaultYear || new Date().getFullYear();
  const [startMonthStr, setStartMonthStr] = useState<string>(
    `${initialYear}-01`
  );
  const [endMonthStr, setEndMonthStr] = useState<string>(`${initialYear}-12`);
  const [viewMode, setViewMode] = useState<"expense" | "income" | "both">(
    "expense"
  );
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set()
  );

  // Sync year if defaultYear changes and user is still on a full Jan-Dec year view
  const currentSelectedYear = useMemo(() => {
    const sParts = startMonthStr.split("-");
    const eParts = endMonthStr.split("-");
    if (
      sParts.length === 2 &&
      eParts.length === 2 &&
      sParts[0] === eParts[0] &&
      sParts[1] === "01" &&
      eParts[1] === "12"
    ) {
      return parseInt(sParts[0], 10);
    }
    return null;
  }, [startMonthStr, endMonthStr]);

  const handleSetFullYear = (year: number) => {
    setStartMonthStr(`${year}-01`);
    setEndMonthStr(`${year}-12`);
  };

  const monthColumns = useMemo(() => {
    const [sYear, sMonth] = startMonthStr.split("-").map(Number);
    const [eYear, eMonth] = endMonthStr.split("-").map(Number);

    let start = new Date(sYear || initialYear, (sMonth || 1) - 1, 1);
    let end = new Date(eYear || initialYear, (eMonth || 12) - 1, 1);

    if (!isValid(start)) start = new Date(initialYear, 0, 1);
    if (!isValid(end)) end = new Date(initialYear, 11, 1);
    if (start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }

    const months = eachMonthOfInterval({ start, end }).slice(0, 24);
    const multiYear =
      months.length > 0 &&
      months[0].getFullYear() !== months[months.length - 1].getFullYear();

    return months.map((m) => ({
      key: format(m, "yyyy-MM"),
      shortLabel: multiYear ? format(m, "MMM yy") : format(m, "MMM"),
      fullLabel: format(m, "MMMM yyyy"),
      start: startOfMonth(m),
      end: endOfMonth(m),
    }));
  }, [startMonthStr, endMonthStr, initialYear]);

  const periodHeadingText = useMemo(() => {
    if (monthColumns.length === 0) return "";
    if (monthColumns.length === 1) return monthColumns[0].fullLabel;
    const first = monthColumns[0];
    const last = monthColumns[monthColumns.length - 1];
    const firstDate = first.start;
    const lastDate = last.start;
    if (firstDate.getFullYear() === lastDate.getFullYear()) {
      return `${format(firstDate, "MMMM")} to ${format(
        lastDate,
        "MMMM yyyy"
      )}`;
    }
    return `${first.fullLabel} to ${last.fullLabel}`;
  }, [monthColumns]);

  const selectedAccount = useMemo(
    () => selectableAccounts.find((a) => a.id === selectedAccountId),
    [selectableAccounts, selectedAccountId]
  );

  const isPrimarySelected = !!selectedAccount?.isPrimary;
  const accountTitle = isPrimarySelected
    ? `Primary (${selectedAccount?.name})`
    : selectedAccount?.name || "Account";

  const toggleExpandCategory = (key: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const { expenseMatrix, incomeMatrix } = useMemo(() => {
    const numMonths = monthColumns.length;
    const pStart = numMonths > 0 ? monthColumns[0].start : new Date();
    const pEnd =
      numMonths > 0 ? monthColumns[numMonths - 1].end : new Date();

    const monthIndexByKey = new Map<string, number>();
    monthColumns.forEach((m, idx) => monthIndexByKey.set(m.key, idx));

    const categoryOrderMap = new Map<string, number>();
    categories.forEach((c) => {
      if (!c || !c.name) return;
      const existing = categoryOrderMap.get(c.name);
      if (existing === undefined || (c.order ?? 999) < existing) {
        categoryOrderMap.set(c.name, c.order ?? 999);
      }
    });

    const expCatMap = new Map<
      string,
      {
        months: number[];
        subMap: Map<string, number[]>;
      }
    >();
    const incCatMap = new Map<
      string,
      {
        months: number[];
        subMap: Map<string, number[]>;
      }
    >();

    // Seed configured categories so all main categories for the account view can be compared cleanly
    categories.forEach((c) => {
      if (!c || !c.name) return;
      if (isPrimarySelected) {
        if (c.type === "expense" && !expCatMap.has(c.name)) {
          expCatMap.set(c.name, {
            months: new Array(numMonths).fill(0),
            subMap: new Map(),
          });
        } else if (c.type === "income" && !incCatMap.has(c.name)) {
          incCatMap.set(c.name, {
            months: new Array(numMonths).fill(0),
            subMap: new Map(),
          });
        }
      }
    });

    const addEntry = (
      targetMap: Map<
        string,
        { months: number[]; subMap: Map<string, number[]> }
      >,
      catName: string,
      subName: string,
      mIdx: number,
      amount: number
    ) => {
      if (!amount || isNaN(amount)) return;
      let catEntry = targetMap.get(catName);
      if (!catEntry) {
        catEntry = {
          months: new Array(numMonths).fill(0),
          subMap: new Map(),
        };
        targetMap.set(catName, catEntry);
      }
      catEntry.months[mIdx] += amount;

      if (subName) {
        let subMonths = catEntry.subMap.get(subName);
        if (!subMonths) {
          subMonths = new Array(numMonths).fill(0);
          catEntry.subMap.set(subName, subMonths);
        }
        subMonths[mIdx] += amount;
      }
    };

    const isInPrimaryEcosystem = (accId?: string) =>
      accId === primaryAccount?.id ||
      accId === "cash-wallet" ||
      accId === "digital-wallet" ||
      (!!accId && creditCardIds.has(accId));

    transactions.forEach((t) => {
      if (!t || !t.date) return;
      const d = new Date(t.date);
      if (!isValid(d) || !isWithinInterval(d, { start: pStart, end: pEnd }))
        return;

      const mKey = format(d, "yyyy-MM");
      const mIdx = monthIndexByKey.get(mKey);
      if (mIdx === undefined) return;

      const amt = Number(t.amount) || 0;

      if (isPrimarySelected) {
        const belongsToPrimary =
          t.accountId === selectedAccountId ||
          t.paymentMethod === "cash" ||
          t.paymentMethod === "digital" ||
          (!!t.accountId && creditCardIds.has(t.accountId));

        if (belongsToPrimary) {
          if (t.type === "income") {
            const cat =
              t.category ||
              (t.categoryId
                ? categories.find((c) => c && c.id === t.categoryId)?.name
                : undefined) ||
              "Uncategorized";
            const sub = t.subcategory || "Unspecified";
            addEntry(incCatMap, cat, sub, mIdx, amt);
          } else if (t.type === "expense") {
            const items =
              t.items && t.items.length > 0
                ? t.items.map((item) => ({
                    cat:
                      item.category ||
                      (item.categoryId
                        ? categories.find((c) => c && c.id === item.categoryId)
                            ?.name
                        : undefined) ||
                      "Uncategorized",
                    sub: item.subcategory || "Unspecified",
                    amount: Number(item.amount) || 0,
                  }))
                : [
                    {
                      cat:
                        t.category ||
                        (t.categoryId
                          ? categories.find((c) => c && c.id === t.categoryId)
                              ?.name
                          : undefined) ||
                        "Uncategorized",
                      sub: t.subcategory || "Unspecified",
                      amount: amt,
                    },
                  ];

            items.forEach((entry) => {
              addEntry(expCatMap, entry.cat, entry.sub, mIdx, entry.amount);
            });
          }
        }
      } else {
        // Secondary account
        if (t.accountId === selectedAccountId) {
          const normAccName = (selectedAccount?.name || "").trim().toLowerCase();
          const resolveSecEntry = (
            rawCat?: string,
            rawSub?: string,
            fallbackCat = "Other"
          ) => {
            const c = (rawCat || "").trim();
            const s = (rawSub || "").trim();
            if (s && (!c || c.toLowerCase() === normAccName)) {
              return {
                cat: s,
                sub: (t.description || "").trim() || s,
              };
            }
            return {
              cat: c || s || fallbackCat,
              sub: s || (t.description || "").trim() || fallbackCat,
            };
          };

          if (t.type === "income") {
            const rawCat =
              t.category ||
              (t.categoryId
                ? categories.find((c) => c && c.id === t.categoryId)?.name
                : undefined);
            const { cat, sub } = resolveSecEntry(
              rawCat,
              t.subcategory,
              "Other Income"
            );
            addEntry(incCatMap, cat, sub, mIdx, amt);
          } else if (t.type === "expense") {
            const items =
              t.items && t.items.length > 0
                ? t.items.map((item) => {
                    const rawCat =
                      item.category ||
                      (item.categoryId
                        ? categories.find((c) => c && c.id === item.categoryId)
                            ?.name
                        : undefined);
                    const { cat } = resolveSecEntry(
                      rawCat,
                      item.subcategory,
                      "Other Expense"
                    );
                    return {
                      cat,
                      sub:
                        (item.description || "").trim() ||
                        (item.subcategory || "").trim() ||
                        "Expense",
                      amount: Number(item.amount) || 0,
                    };
                  })
                : [
                    (() => {
                      const rawCat =
                        t.category ||
                        (t.categoryId
                          ? categories.find((c) => c && c.id === t.categoryId)
                              ?.name
                          : undefined);
                      const { cat, sub } = resolveSecEntry(
                        rawCat,
                        t.subcategory,
                        "Other Expense"
                      );
                      return {
                        cat,
                        sub,
                        amount: amt,
                      };
                    })(),
                  ];
            items.forEach((entry) => {
              addEntry(expCatMap, entry.cat, entry.sub, mIdx, entry.amount);
            });
          }
        }

        if (t.type === "transfer") {
          if (t.toAccountId === selectedAccountId) {
            const sourceName =
              accounts.find((a) => a.id === t.fromAccountId)?.name ||
              (t.fromAccountId === "cash-wallet"
                ? "Cash Wallet"
                : t.fromAccountId === "digital-wallet"
                ? "Digital Wallet"
                : "External");
            const catLabel = t.loanTransactionId
              ? "Loan Inflow"
              : "Transfer Credit";
            addEntry(
              incCatMap,
              catLabel,
              t.description || `From ${sourceName}`,
              mIdx,
              amt
            );
          }
          if (t.fromAccountId === selectedAccountId) {
            const destName =
              accounts.find((a) => a.id === t.toAccountId)?.name ||
              (t.toAccountId === "cash-wallet"
                ? "Cash Wallet"
                : t.toAccountId === "digital-wallet"
                ? "Digital Wallet"
                : "External");
            const catLabel = t.loanTransactionId
              ? "Loan Outflow"
              : "Transfer Debit";
            addEntry(
              expCatMap,
              catLabel,
              t.description || `To ${destName}`,
              mIdx,
              amt
            );
          }
        }
      }
    });

    const buildMatrix = (
      sourceMap: Map<
        string,
        { months: number[]; subMap: Map<string, number[]> }
      >
    ): MatrixData => {
      const rows: CategoryRowData[] = [];
      const monthTotals = new Array(numMonths).fill(0);
      let grandTotal = 0;

      sourceMap.forEach((value, categoryName) => {
        const rowTotal = value.months.reduce((s, v) => s + v, 0);
        // Only show categories that have activity or are configured with non-zero values
        if (rowTotal === 0) return;

        value.months.forEach((v, idx) => {
          monthTotals[idx] += v;
        });
        grandTotal += rowTotal;

        const subcategories: SubcategoryRowData[] = [];
        value.subMap.forEach((subMonths, subName) => {
          const subTotal = subMonths.reduce((s, v) => s + v, 0);
          if (subTotal > 0) {
            subcategories.push({
              name: subName,
              monthValues: subMonths,
              total: subTotal,
            });
          }
        });
        subcategories.sort((a, b) => b.total - a.total);

        rows.push({
          categoryName,
          order: categoryOrderMap.get(categoryName) ?? 999,
          monthValues: value.months,
          total: rowTotal,
          subcategories,
        });
      });

      rows.sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return b.total - a.total;
      });

      return { rows, monthTotals, grandTotal };
    };

    return {
      expenseMatrix: buildMatrix(expCatMap),
      incomeMatrix: buildMatrix(incCatMap),
    };
  }, [
    monthColumns,
    categories,
    transactions,
    selectedAccountId,
    isPrimarySelected,
    primaryAccount,
    creditCardIds,
    accounts,
  ]);

  const renderMatrixCard = (
    title: string,
    subtitle: string,
    matrix: MatrixData,
    type: "expense" | "income"
  ) => {
    const isExpense = type === "expense";
    const accentColor = isExpense ? "text-red-600" : "text-green-600";

    return (
      <Card className="border bg-card shadow-sm overflow-hidden">
        <CardHeader className="pb-3 border-b bg-muted/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  "h-8 w-8 rounded-lg flex items-center justify-center flex-shrink-0",
                  isExpense
                    ? "bg-red-500/10 text-red-600"
                    : "bg-emerald-500/10 text-green-600"
                )}
              >
                {isExpense ? (
                  <TrendingDown className="h-4 w-4" />
                ) : (
                  <TrendingUp className="h-4 w-4" />
                )}
              </div>
              <div>
                <CardTitle className="text-base font-bold tracking-tight">
                  {title}
                </CardTitle>
                <CardDescription className="text-xs">
                  {subtitle}
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-3 self-start sm:self-center">
              <div className="text-right">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">
                  Period Grand Total
                </span>
                <span
                  className={cn(
                    "text-base font-bold font-mono tabular-nums",
                    accentColor
                  )}
                >
                  {formatCurrency(matrix.grandTotal)}
                </span>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table className="text-xs border-collapse">
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="sticky left-0 z-20 bg-muted/95 backdrop-blur-sm min-w-[185px] max-w-[220px] font-bold text-foreground border-r">
                    Main Category
                  </TableHead>
                  {monthColumns.map((m) => (
                    <TableHead
                      key={m.key}
                      className="text-right font-semibold text-foreground min-w-[92px] whitespace-nowrap px-2.5"
                    >
                      {m.shortLabel}
                    </TableHead>
                  ))}
                  <TableHead className="text-right font-bold text-foreground min-w-[115px] whitespace-nowrap bg-muted/80 border-l px-3">
                    Total
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {matrix.rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={monthColumns.length + 2}
                      className="text-center py-8 text-muted-foreground italic"
                    >
                      No {type} category records found for {accountTitle} during{" "}
                      {periodHeadingText}.
                    </TableCell>
                  </TableRow>
                ) : (
                  matrix.rows.map((row) => {
                    const rowKey = `${type}-${row.categoryName}`;
                    const isExpanded = expandedCategories.has(rowKey);
                    const hasSubs = row.subcategories.length > 0;

                    return (
                      <React.Fragment key={rowKey}>
                        <TableRow
                          className={cn(
                            "group transition-colors",
                            hasSubs && "cursor-pointer hover:bg-muted/40",
                            isExpanded && "bg-muted/25"
                          )}
                          onClick={() => hasSubs && toggleExpandCategory(rowKey)}
                        >
                          <TableCell className="sticky left-0 z-10 bg-card group-hover:bg-muted/40 font-semibold text-foreground border-r py-2.5">
                            <div className="flex items-center gap-1.5">
                              {hasSubs ? (
                                isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                                ) : (
                                  <ChevronRightSmall className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                                )
                              ) : (
                                <span className="w-3.5 inline-block flex-shrink-0" />
                              )}
                              <span className="truncate" title={row.categoryName}>
                                {row.categoryName}
                              </span>
                            </div>
                          </TableCell>
                          {row.monthValues.map((val, mIdx) => (
                            <TableCell
                              key={monthColumns[mIdx].key}
                              className={cn(
                                "text-right font-mono tabular-nums px-2.5 py-2.5 whitespace-nowrap",
                                val > 0
                                  ? "text-foreground font-medium"
                                  : "text-muted-foreground/40"
                              )}
                            >
                              {val > 0 ? formatCurrency(val) : "-"}
                            </TableCell>
                          ))}
                          <TableCell
                            className={cn(
                              "text-right font-mono tabular-nums font-bold bg-muted/20 border-l px-3 py-2.5 whitespace-nowrap",
                              accentColor
                            )}
                          >
                            {formatCurrency(row.total)}
                          </TableCell>
                        </TableRow>

                        {isExpanded &&
                          row.subcategories.map((sub) => (
                            <TableRow
                              key={`${rowKey}-${sub.name}`}
                              className="bg-muted/10 hover:bg-muted/20 text-[11px]"
                            >
                              <TableCell className="sticky left-0 z-10 bg-muted/30 pl-7 text-muted-foreground border-r py-1.5">
                                <span className="truncate block" title={sub.name}>
                                  {sub.name}
                                </span>
                              </TableCell>
                              {sub.monthValues.map((val, mIdx) => (
                                <TableCell
                                  key={monthColumns[mIdx].key}
                                  className={cn(
                                    "text-right font-mono tabular-nums px-2.5 py-1.5 whitespace-nowrap",
                                    val > 0
                                      ? "text-muted-foreground"
                                      : "text-muted-foreground/30"
                                  )}
                                >
                                  {val > 0 ? formatCurrency(val) : "-"}
                                </TableCell>
                              ))}
                              <TableCell className="text-right font-mono tabular-nums font-semibold text-muted-foreground bg-muted/15 border-l px-3 py-1.5 whitespace-nowrap">
                                {formatCurrency(sub.total)}
                              </TableCell>
                            </TableRow>
                          ))}
                      </React.Fragment>
                    );
                  })
                )}
              </TableBody>

              <TableFooter>
                <TableRow className="bg-muted/60 hover:bg-muted/60 border-t-2 font-bold">
                  <TableCell className="sticky left-0 z-20 bg-muted/95 backdrop-blur-sm font-bold text-foreground border-r py-3">
                    Monthly Total
                  </TableCell>
                  {matrix.monthTotals.map((mTot, mIdx) => (
                    <TableCell
                      key={monthColumns[mIdx].key}
                      className={cn(
                        "text-right font-mono tabular-nums font-bold px-2.5 py-3 whitespace-nowrap",
                        mTot > 0 ? accentColor : "text-muted-foreground/50"
                      )}
                    >
                      {mTot > 0 ? formatCurrency(mTot) : "-"}
                    </TableCell>
                  ))}
                  <TableCell
                    className={cn(
                      "text-right font-mono tabular-nums font-extrabold bg-primary/10 border-l px-3 py-3 whitespace-nowrap text-sm",
                      accentColor
                    )}
                  >
                    {formatCurrency(matrix.grandTotal)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      {/* Control & Period Header Card */}
      <Card className="border bg-card shadow-sm">
        <CardHeader className="pb-4 border-b bg-muted/20">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0 mt-0.5">
                <CalendarRange className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-lg font-bold tracking-tight">
                  {accountTitle} — Main Categories Comparison (
                  {periodHeadingText})
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Month-wise main category totals with full-period category sums
                  (rightmost column) and monthly &amp; grand totals (bottom
                  row). Click any category row to expand sub-categories.
                </CardDescription>
              </div>
            </div>

            {/* Year Quick Stepper & Type Filter */}
            <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
              <div className="inline-flex items-center gap-1 rounded-lg border bg-background p-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() =>
                    handleSetFullYear(
                      (currentSelectedYear || initialYear) - 1
                    )
                  }
                  title="Previous full year (Jan - Dec)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="text-xs font-semibold tabular-nums px-2 whitespace-nowrap">
                  {currentSelectedYear
                    ? `Jan – Dec ${currentSelectedYear}`
                    : "Custom Period"}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() =>
                    handleSetFullYear(
                      (currentSelectedYear || initialYear) + 1
                    )
                  }
                  title="Next full year (Jan - Dec)"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="inline-flex items-center rounded-lg border bg-background p-1 gap-1">
                <Button
                  type="button"
                  variant={viewMode === "expense" ? "default" : "ghost"}
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setViewMode("expense")}
                >
                  Expenses
                </Button>
                <Button
                  type="button"
                  variant={viewMode === "income" ? "default" : "ghost"}
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setViewMode("income")}
                >
                  Income
                </Button>
                <Button
                  type="button"
                  variant={viewMode === "both" ? "default" : "ghost"}
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setViewMode("both")}
                >
                  Both
                </Button>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            {/* Account Selector Pills */}
            <div className="space-y-1.5 flex-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-primary" />
                Select Account Tab to Compare
              </span>
              <div className="flex flex-wrap gap-1.5">
                {selectableAccounts.map((acc) => {
                  const isActive = acc.id === selectedAccountId;
                  return (
                    <Button
                      key={acc.id}
                      type="button"
                      variant={isActive ? "default" : "outline"}
                      size="sm"
                      className="h-8 text-xs font-semibold"
                      onClick={() => setSelectedAccountId(acc.id)}
                    >
                      {acc.isPrimary ? `Primary (${acc.name})` : acc.name}
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* Custom Month Range Pickers */}
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  From Month
                </label>
                <input
                  type="month"
                  value={startMonthStr}
                  onChange={(e) =>
                    e.target.value && setStartMonthStr(e.target.value)
                  }
                  className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  To Month
                </label>
                <input
                  type="month"
                  value={endMonthStr}
                  onChange={(e) =>
                    e.target.value && setEndMonthStr(e.target.value)
                  }
                  className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium"
                />
              </div>
              {!currentSelectedYear && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => handleSetFullYear(initialYear)}
                >
                  Reset to {initialYear}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Expense Categories Matrix */}
      {(viewMode === "expense" || viewMode === "both") &&
        renderMatrixCard(
          `${accountTitle} — Expense Categories (${periodHeadingText})`,
          "Main expense categories on rows, monthly totals across columns, category period total on the right, and monthly & grand totals on the bottom row.",
          expenseMatrix,
          "expense"
        )}

      {/* Income Categories Matrix */}
      {(viewMode === "income" || viewMode === "both") &&
        renderMatrixCard(
          `${accountTitle} — Income Categories (${periodHeadingText})`,
          "Main income sources on rows, monthly totals across columns, source period total on the right, and monthly & grand totals on the bottom row.",
          incomeMatrix,
          "income"
        )}
    </div>
  );
}
