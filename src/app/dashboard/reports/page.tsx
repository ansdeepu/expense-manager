
"use client";

import React, { useState, useEffect, useMemo } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, query, where, onSnapshot, orderBy, doc } from "firebase/firestore";
import type { Account, Transaction, Category, Loan } from "@/lib/data";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportView } from "@/components/dashboard/reports/report-view";
import { PeriodComparisonView } from "@/components/dashboard/reports/period-comparison-view";
import { AccountInspectorDialog } from "@/components/dashboard/account-inspector-dialog";
import { useAuthState } from "@/hooks/use-auth-state";
import { isAfter, parseISO, format } from "date-fns";
import { useReportDate } from "@/context/report-date-context";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, ShieldCheck, CalendarRange } from "lucide-react";
import { cn } from "@/lib/utils";


const formatCurrency = (amount: number) => {
  let val = amount;
  if (Object.is(val, -0)) val = 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(val);
};

export default function ReportsPage() {
  const [user, userLoading] = useAuthState();
  const [rawAccounts, setRawAccounts] = useState<Omit<Account, 'balance'>[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const { currentDate, goToPreviousMonth, goToNextMonth } = useReportDate();

  useEffect(() => {
    if (user) {
      setDataLoading(true);
      const accountsQuery = query(collection(db, "accounts"), where("userId", "==", user.uid));
      const unsubscribeAccounts = onSnapshot(accountsQuery, (snapshot) => {
        const userAccounts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Omit<Account, 'balance'>));
        setRawAccounts(userAccounts);
      });

      const transactionsQuery = query(collection(db, "transactions"), where("userId", "==", user.uid));
      const unsubscribeTransactions = onSnapshot(transactionsQuery, (snapshot) => {
        setTransactions(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Transaction)));
      });

      const categoriesQuery = query(collection(db, "categories"), where("userId", "==", user.uid));
      const unsubscribeCategories = onSnapshot(categoriesQuery, (snapshot) => {
        setCategories(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Category)));
      });
      
      const loansQuery = query(collection(db, "loans"), where("userId", "==", user.uid));
      const unsubscribeLoans = onSnapshot(loansQuery, (snapshot) => {
          const userLoans = snapshot.docs.map((doc) => {
          const data = doc.data();
          const transactions = data.transactions || [];
          const totalLoan = transactions.filter((t: any) => t.type === 'loan').reduce((sum: number, t: any) => sum + t.amount, 0);
          const totalRepayment = transactions.filter((t: any) => t.type === 'repayment').reduce((sum: number, t: any) => sum + t.amount, 0);
          return {
            id: doc.id,
            ...data,
            transactions,
            totalLoan,
            totalRepayment,
            balance: totalLoan - totalRepayment,
          } as Loan;
        });
        setLoans(userLoans);
        setDataLoading(false);
      });

      return () => {
        unsubscribeAccounts();
        unsubscribeTransactions();
        unsubscribeCategories();
        unsubscribeLoans();
      };
    } else if (!userLoading) {
      setDataLoading(false);
    }
  }, [user, userLoading]);

  const { accountBalances, cashWalletBalance, digitalWalletBalance } = useMemo(() => {
    let cashBalance = 0;
    let digitalBalance = 0;
    const balances: { [key: string]: number } = {};
    const accountMap = new Map(rawAccounts.map(acc => [acc.id, acc]));

    rawAccounts.forEach(acc => {
        balances[acc.id] = 0;
    });

    const chronologicalTransactions = [...transactions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    
    chronologicalTransactions.forEach(t => {
      if (t.type === 'income' && t.accountId && balances[t.accountId] !== undefined) {
          const account = accountMap.get(t.accountId);
          if (account?.type !== 'card') {
            balances[t.accountId] += t.amount;
          }
      } else if (t.type === 'expense') {
        if (t.paymentMethod === 'online' && t.accountId && balances[t.accountId] !== undefined) {
            const account = accountMap.get(t.accountId);
            if (account?.type === 'card') {
              balances[t.accountId] += t.amount; 
            } else {
              balances[t.accountId] -= t.amount;
            }
        } else if (t.paymentMethod === 'cash') {
          cashBalance -= t.amount;
        } else if (t.paymentMethod === 'digital') {
          digitalBalance -= t.amount;
        }
      } else if (t.type === 'transfer') {
        if (t.fromAccountId && balances[t.fromAccountId] !== undefined) {
          const fromAccount = accountMap.get(t.fromAccountId);
          if (fromAccount?.type === 'card') {
            balances[t.fromAccountId] += t.amount;
          } else {
            balances[t.fromAccountId] -= t.amount;
          }
        } else if (t.fromAccountId === 'cash-wallet') {
          cashBalance -= t.amount;
        } else if (t.fromAccountId === 'digital-wallet') {
          digitalBalance -= t.amount;
        }

        if (t.toAccountId && balances[t.toAccountId] !== undefined) {
           const toAccount = accountMap.get(t.toAccountId);
           if (toAccount?.type === 'card') {
             balances[t.toAccountId] -= t.amount;
           } else {
             balances[t.toAccountId] += t.amount;
           }
        } else if (t.toAccountId === 'cash-wallet') {
          cashBalance += t.amount;
        } else if (t.toAccountId === 'digital-wallet') {
          digitalBalance += t.amount;
        }
      }
    });

    return { 
      accountBalances: balances, 
      cashWalletBalance: cashBalance,
      digitalWalletBalance: digitalBalance 
    };
  }, [rawAccounts, transactions]);
  
  const accounts = useMemo(() => {
    return rawAccounts
      .map(acc => ({
          ...acc,
          balance: accountBalances[acc.id] ?? 0,
      }))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [rawAccounts, accountBalances]);

  const primaryAccount = accounts.find(a => a.isPrimary);

  if (userLoading || dataLoading) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </CardHeader>
          <CardTitle>
            <Skeleton className="h-10 w-full mb-6" />
            <Skeleton className="h-96 w-full" />
          </CardTitle>
        </Card>
      </div>
    );
  }
  
  // Filter out Credit Card tab as requested
  const filteredAccounts = accounts.filter(acc => acc.type !== 'card');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Monthly Reports</h1>
          <p className="text-sm text-muted-foreground">
            An overview of your finances for {format(currentDate, "MMMM yyyy")}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 text-xs font-semibold"
            onClick={() => setIsInspectorOpen(true)}
          >
            <ShieldCheck className="h-4 w-4 text-primary" />
            Inspect Accounts
          </Button>
          <div className="inline-flex items-center gap-1 rounded-lg border bg-card p-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={goToPreviousMonth}
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm font-semibold tabular-nums w-32 text-center whitespace-nowrap">
              {format(currentDate, "MMMM yyyy")}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={goToNextMonth}
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      <Tabs defaultValue={primaryAccount?.id} className="w-full">
        <TabsList className="flex w-full overflow-x-auto h-auto p-1.5 bg-muted/70 rounded-lg gap-1.5 justify-start">
          {primaryAccount && (
            <TabsTrigger
              value={primaryAccount.id}
              className="flex-shrink-0 flex flex-col h-auto px-3.5 py-2.5 items-start text-left min-w-64 rounded-md border border-transparent data-[state=active]:border-primary/40 data-[state=active]:bg-background data-[state=active]:shadow-sm"
            >
              <span className="font-semibold text-sm text-foreground whitespace-nowrap">
                Primary ({primaryAccount.name})
              </span>
              <div className="w-full text-xs text-muted-foreground mt-1.5 space-y-1">
                <div className="flex justify-between items-center gap-4 tabular-nums">
                  <span>Bank: {formatCurrency(primaryAccount.balance)}</span>
                  <span>Wallets: {formatCurrency(cashWalletBalance + digitalWalletBalance)}</span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-border/60">
                  <span>Ecosystem Total</span>
                  <span className="font-mono tabular-nums font-bold text-primary">
                    {formatCurrency(primaryAccount.balance + cashWalletBalance + digitalWalletBalance)}
                  </span>
                </div>
              </div>
            </TabsTrigger>
          )}
          {filteredAccounts
            .filter((account) => !account.isPrimary)
            .map((account) => (
              <TabsTrigger
                key={account.id}
                value={account.id}
                className="flex-shrink-0 flex flex-col justify-center h-auto px-4 py-2.5 min-w-36 rounded-md border border-transparent data-[state=active]:border-primary/40 data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                  {account.name}
                </span>
                <span className="font-mono tabular-nums font-bold text-sm text-primary mt-0.5 whitespace-nowrap">
                  {formatCurrency(account.balance)}
                </span>
              </TabsTrigger>
            ))}
          <TabsTrigger
            value="period-comparison"
            className="flex-shrink-0 flex flex-col justify-center h-auto px-4 py-2.5 min-w-44 rounded-md border border-transparent data-[state=active]:border-primary/40 data-[state=active]:bg-background data-[state=active]:shadow-sm"
          >
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap flex items-center gap-1.5">
              <CalendarRange className="h-3.5 w-3.5 text-primary" />
              Period Comparison
            </span>
            <span className="font-mono tabular-nums font-bold text-sm text-primary mt-0.5 whitespace-nowrap">
              Jan – Dec {format(currentDate, "yyyy")}
            </span>
          </TabsTrigger>
        </TabsList>

        {accounts.map((account) => (
          <TabsContent key={account.id} value={account.id} className="mt-6">
            <ReportView
              transactions={transactions}
              categories={categories}
              accounts={accounts}
              loans={loans}
              isOverallSummary={false}
              accountId={account.id}
              isPrimaryReport={!!account.isPrimary}
              onOpenInspector={() => setIsInspectorOpen(true)}
            />
          </TabsContent>
        ))}

        <TabsContent value="period-comparison" className="mt-6">
          <PeriodComparisonView
            transactions={transactions}
            categories={categories}
            accounts={accounts}
            loans={loans}
            defaultYear={currentDate.getFullYear()}
          />
        </TabsContent>
      </Tabs>

      <AccountInspectorDialog
        isOpen={isInspectorOpen}
        onOpenChange={setIsInspectorOpen}
        accounts={accounts}
        transactions={transactions}
        categories={categories}
        loans={loans}
        referenceDate={currentDate}
      />
    </div>
  );
}
