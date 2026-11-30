"use client";

import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Account, Category, Transaction, Loan } from "@/lib/data";
import { db } from "@/lib/firebase";
import {
  collection,
  addDoc,
  query,
  where,
  onSnapshot,
  orderBy,
  doc,
  updateDoc,
  deleteField,
  getDocs,
} from "firebase/firestore";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useAuthState } from "@/hooks/use-auth-state";
import { Textarea } from "@/components/ui/textarea";
import { History, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

const evaluateMath = (expression: string): number | null => {
  try {
    if (/[^0-9+\-*/.() ]/.test(expression)) {
      return null;
    }
    const result = eval(expression);
    if (typeof result === "number" && isFinite(result)) {
      return result;
    }
    return null;
  } catch {
    return null;
  }
};

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
};

interface ExpenseItem {
  id: number;
  description: string;
  amount: string;
  categoryId: string;
  subcategory: string;
  categoryAutoFilled?: boolean;
  autoFilledDescription?: string;
}

interface DescriptionSuggestion {
  description: string;
  normalized: string;
  count: number;
  lastUsedTime: number;
  lastCategoryId?: string;
  lastCategoryName?: string;
  lastSubcategory?: string;
  types: Set<string>;
}

const parseActiveCommaSegment = (rawValue: string) => {
  const lastCommaIdx = rawValue.lastIndexOf(",");
  if (lastCommaIdx === -1) {
    return {
      hasComma: false,
      prefix: "",
      activeToken: rawValue.trim(),
      existingTokens: new Set<string>(),
    };
  }
  const beforeComma = rawValue.slice(0, lastCommaIdx);
  const afterComma = rawValue.slice(lastCommaIdx + 1);
  const existingTokens = new Set(
    beforeComma
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return {
    hasComma: true,
    prefix: `${beforeComma.trimEnd()}, `,
    activeToken: afterComma.trim(),
    existingTokens,
  };
};

type ActiveFieldTarget =
  | { kind: "expense"; index: number }
  | { kind: "income" }
  | { kind: "transfer" };

interface DropdownPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function AddTransactionDialog({
  isOpen,
  onOpenChange,
  accounts: accountData,
  transactionToEdit,
  transactions: passedTransactions,
  loans: passedLoans,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: (Account | { id: string; name: string; balance: number })[];
  transactionToEdit?: Transaction | null;
  transactions?: Transaction[];
  loans?: Loan[];
}) {
  const [user] = useAuthState();
  const [categories, setCategories] = useState<Category[]>([]);
  const [fallbackTransactions, setFallbackTransactions] = useState<
    Transaction[]
  >([]);
  const [transactionType, setTransactionType] =
    useState<Transaction["type"]>("expense");
  const { toast } = useToast();
  const isEditMode = !!transactionToEdit;

  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [isSubmitting, setIsSubmitting] = useState(false);

  const primaryAccount = accountData.find(
    (acc) => "isPrimary" in acc && (acc as Account).isPrimary
  );
  const primaryAccountId = primaryAccount?.id;

  const [expenseItems, setExpenseItems] = useState<ExpenseItem[]>([
    { id: Date.now(), description: "", amount: "", categoryId: "", subcategory: "" },
  ]);
  const [expensePaymentMethod, setExpensePaymentMethod] = useState<
    string | undefined
  >(primaryAccountId);
  const [expenseFrequency, setExpenseFrequency] = useState<
    "regular" | "occasional"
  >("regular");

  const [incomeAmount, setIncomeAmount] = useState("");
  const [incomeDescription, setIncomeDescription] = useState("");
  const [incomeCategory, setIncomeCategory] = useState<string | undefined>();
  const [incomeSubcategory, setIncomeSubcategory] = useState<
    string | undefined
  >();
  const [incomeCategoryAutoFilled, setIncomeCategoryAutoFilled] =
    useState(false);
  const [incomeAutoFilledDescription, setIncomeAutoFilledDescription] =
    useState<string | undefined>();
  const [incomeAccountId, setIncomeAccountId] = useState<string | undefined>(
    primaryAccountId
  );

  const [transferAmount, setTransferAmount] = useState("");
  const [transferDescription, setTransferDescription] = useState("");
  const [fromAccountId, setFromAccountId] = useState<string | undefined>();
  const [toAccountId, setToAccountId] = useState<string | undefined>();

  // Autocomplete suggestion positioning & active field refs/state
  const dialogContainerRef = useRef<HTMLDivElement | null>(null);
  const dropdownMenuRef = useRef<HTMLDivElement | null>(null);
  const activeElementRef = useRef<HTMLTextAreaElement | null>(null);
  const optionButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const wasOpenRef = useRef(false);

  const [activeTarget, setActiveTarget] = useState<ActiveFieldTarget | null>(
    null
  );
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [dropdownCoords, setDropdownCoords] =
    useState<DropdownPosition | null>(null);

  useEffect(() => {
    if (user && db) {
      const categoriesQuery = query(
        collection(db, "categories"),
        where("userId", "==", user.uid),
        orderBy("order", "asc")
      );
      const unsubscribeCategories = onSnapshot(categoriesQuery, (snapshot) => {
        setCategories(
          snapshot.docs.map(
            (doc) => ({ id: doc.id, ...doc.data() } as Category)
          )
        );
      });
      return () => unsubscribeCategories();
    }
  }, [user]);

  // Fallback subscription only if transactions prop is not passed from parent page
  useEffect(() => {
    if (passedTransactions !== undefined || !user || !db || !isOpen) return;
    const txQuery = query(
      collection(db, "transactions"),
      where("userId", "==", user.uid)
    );
    const unsubscribe = onSnapshot(txQuery, (snapshot) => {
      setFallbackTransactions(
        snapshot.docs.map(
          (doc) => ({ id: doc.id, ...doc.data() } as Transaction)
        )
      );
    });
    return () => unsubscribe();
  }, [passedTransactions, user, isOpen]);

  const effectiveTransactions = passedTransactions ?? fallbackTransactions;
  const effectiveLoans = passedLoans ?? [];

  // Aggregate all unique descriptions (both full phrases and comma-separated items) across transactions, split items, and loans
  const allDescriptionSuggestions = useMemo(() => {
    const map = new Map<string, DescriptionSuggestion>();

    const recordSingleEntry = (params: {
      text: string;
      time: number;
      type: string;
      categoryId?: string;
      categoryName?: string;
      subcategory?: string;
    }) => {
      const cleaned = params.text.trim();
      if (!cleaned) return;
      const normalized = cleaned.toLowerCase();

      const resolvedCategoryName =
        params.categoryName ||
        (params.categoryId
          ? categories.find((c) => c.id === params.categoryId)?.name
          : undefined);

      const existing = map.get(normalized);
      if (!existing) {
        map.set(normalized, {
          description: cleaned,
          normalized,
          count: 1,
          lastUsedTime: params.time,
          lastCategoryId: params.categoryId || undefined,
          lastCategoryName: resolvedCategoryName || undefined,
          lastSubcategory: params.subcategory || undefined,
          types: new Set([params.type]),
        });
      } else {
        existing.count += 1;
        existing.types.add(params.type);
        if (params.time >= existing.lastUsedTime) {
          existing.description = cleaned;
          existing.lastUsedTime = params.time;
          if (params.categoryId || resolvedCategoryName) {
            existing.lastCategoryId =
              params.categoryId || existing.lastCategoryId;
            existing.lastCategoryName =
              resolvedCategoryName || existing.lastCategoryName;
          }
          if (params.subcategory) {
            existing.lastSubcategory = params.subcategory;
          }
        } else {
          if (!existing.lastCategoryId && params.categoryId) {
            existing.lastCategoryId = params.categoryId;
          }
          if (!existing.lastCategoryName && resolvedCategoryName) {
            existing.lastCategoryName = resolvedCategoryName;
          }
          if (!existing.lastSubcategory && params.subcategory) {
            existing.lastSubcategory = params.subcategory;
          }
        }
      }
    };

    const recordDescription = (params: {
      rawText?: string | null;
      dateStr?: string | null;
      type: string;
      categoryId?: string;
      categoryName?: string;
      subcategory?: string;
    }) => {
      const text = (params.rawText || "").trim();
      if (!text) return;
      const time = params.dateStr ? new Date(params.dateStr).getTime() || 0 : 0;

      // Record full description
      recordSingleEntry({
        text,
        time,
        type: params.type,
        categoryId: params.categoryId,
        categoryName: params.categoryName,
        subcategory: params.subcategory,
      });

      // Also index each individual comma-separated item (e.g. "Kayam, Thumara" -> "Kayam" & "Thumara")
      if (text.includes(",")) {
        const parts = text
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean);
        if (parts.length > 1) {
          parts.forEach((part) => {
            recordSingleEntry({
              text: part,
              time,
              type: params.type,
              categoryId: params.categoryId,
              categoryName: params.categoryName,
              subcategory: params.subcategory,
            });
          });
        }
      }
    };

    effectiveTransactions.forEach((tx) => {
      if (!tx) return;
      recordDescription({
        rawText: tx.description,
        dateStr: tx.date,
        type: tx.type || "expense",
        categoryId: tx.categoryId,
        categoryName: tx.category,
        subcategory: tx.subcategory,
      });

      if (Array.isArray(tx.items)) {
        tx.items.forEach((item) => {
          if (!item) return;
          recordDescription({
            rawText: item.description,
            dateStr: tx.date,
            type: tx.type || "expense",
            categoryId: item.categoryId,
            categoryName: item.category,
            subcategory: item.subcategory,
          });
        });
      }
    });

    effectiveLoans.forEach((loan) => {
      if (!loan || !Array.isArray(loan.transactions)) return;
      loan.transactions.forEach((lt) => {
        if (!lt) return;
        recordDescription({
          rawText: lt.description,
          dateStr: lt.date,
          type: "transfer",
        });
      });
    });

    return Array.from(map.values());
  }, [effectiveTransactions, effectiveLoans, categories]);

  const currentActiveQuery = useMemo(() => {
    if (!activeTarget) return "";
    if (activeTarget.kind === "expense") {
      return expenseItems[activeTarget.index]?.description || "";
    }
    if (activeTarget.kind === "income") {
      return incomeDescription;
    }
    return transferDescription;
  }, [activeTarget, expenseItems, incomeDescription, transferDescription]);

  const activeRowCategoryContext = useMemo(() => {
    if (!activeTarget) return { categoryId: "", categoryName: "", subcategory: "" };
    if (activeTarget.kind === "expense") {
      const row = expenseItems[activeTarget.index];
      const catId = row?.categoryId || "";
      const catName =
        categories.find((c) => c.id === catId)?.name?.toLowerCase() || "";
      return {
        categoryId: catId,
        categoryName: catName,
        subcategory: (row?.subcategory || "").toLowerCase(),
      };
    }
    if (activeTarget.kind === "income") {
      const catId = incomeCategory || "";
      const catName =
        categories.find((c) => c.id === catId)?.name?.toLowerCase() || "";
      return {
        categoryId: catId,
        categoryName: catName,
        subcategory: (incomeSubcategory || "").toLowerCase(),
      };
    }
    return { categoryId: "", categoryName: "", subcategory: "" };
  }, [activeTarget, expenseItems, incomeCategory, incomeSubcategory, categories]);

  const activeSegmentInfo = useMemo(
    () => parseActiveCommaSegment(currentActiveQuery),
    [currentActiveQuery]
  );

  const filteredSuggestions = useMemo(() => {
    if (!activeTarget) return [];
    const { hasComma, activeToken, existingTokens } = activeSegmentInfo;
    const queryText = activeToken.toLowerCase();

    if (!queryText) return [];

    const matches = allDescriptionSuggestions.filter((item) => {
      if (!item.normalized.includes(queryText)) return false;
      // When typing after a comma, suggest individual items (skip multi-item phrases & already-typed items)
      if (hasComma) {
        if (item.description.includes(",")) return false;
        if (existingTokens.has(item.normalized)) return false;
      }
      return true;
    });

    if (
      matches.length === 1 &&
      matches[0].normalized === queryText &&
      matches[0].description === activeToken
    ) {
      return [];
    }

    const activeType = activeTarget.kind;
    const { categoryId: rowCatId, categoryName: rowCatName, subcategory: rowSubcat } =
      activeRowCategoryContext;

    return matches
      .sort((a, b) => {
        // 1. Exact prefix match on the active segment first
        const aStarts = a.normalized.startsWith(queryText) ? 1 : 0;
        const bStarts = b.normalized.startsWith(queryText) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;

        // 2. If row already has a Sub-category selected, boost matching sub-category items
        if (rowSubcat) {
          const aSameSub = (a.lastSubcategory || "").toLowerCase() === rowSubcat ? 1 : 0;
          const bSameSub = (b.lastSubcategory || "").toLowerCase() === rowSubcat ? 1 : 0;
          if (aSameSub !== bSameSub) return bSameSub - aSameSub;
        }

        // 3. If row already has a Category selected, boost matching category items
        if (rowCatId || rowCatName) {
          const aSameCat =
            (rowCatId && a.lastCategoryId === rowCatId) ||
            (rowCatName && (a.lastCategoryName || "").toLowerCase() === rowCatName)
              ? 1
              : 0;
          const bSameCat =
            (rowCatId && b.lastCategoryId === rowCatId) ||
            (rowCatName && (b.lastCategoryName || "").toLowerCase() === rowCatName)
              ? 1
              : 0;
          if (aSameCat !== bSameCat) return bSameCat - aSameCat;
        }

        // 4. Prioritize descriptions used in the current transaction tab type
        const aSameType = a.types.has(activeType) ? 1 : 0;
        const bSameType = b.types.has(activeType) ? 1 : 0;
        if (aSameType !== bSameType) return bSameType - aSameType;

        // 5. Frequency of use, then most recently used
        if (a.count !== b.count) return b.count - a.count;

        return b.lastUsedTime - a.lastUsedTime;
      })
      .slice(0, 10);
  }, [
    activeTarget,
    activeSegmentInfo,
    allDescriptionSuggestions,
    activeRowCategoryContext,
  ]);

  const updateDropdownPosition = useCallback(() => {
    if (!activeElementRef.current || !dialogContainerRef.current) return;
    const inputRect = activeElementRef.current.getBoundingClientRect();
    const containerRect = dialogContainerRef.current.getBoundingClientRect();
    const viewportHeight = window.innerHeight;

    const spaceBelow = viewportHeight - inputRect.bottom - 16;
    const spaceAbove = inputRect.top - 16;
    const preferredHeight = 260;

    // Flip upward if space below is tight and space above is larger
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      140,
      Math.min(preferredHeight, openUpward ? spaceAbove - 8 : spaceBelow - 8)
    );

    const width = Math.min(
      Math.max(inputRect.width, 320),
      Math.max(containerRect.width - 8, 280)
    );
    let left = inputRect.left - containerRect.left;
    if (left + width > containerRect.width) {
      left = Math.max(0, containerRect.width - width);
    }

    if (openUpward) {
      setDropdownCoords({
        bottom: containerRect.bottom - inputRect.top + 4,
        left,
        width,
        maxHeight,
      });
    } else {
      setDropdownCoords({
        top: inputRect.bottom - containerRect.top + 4,
        left,
        width,
        maxHeight,
      });
    }
  }, []);

  useEffect(() => {
    setHighlightedIndex(0);
    if (dropdownOpen) {
      updateDropdownPosition();
    }
  }, [currentActiveQuery, dropdownOpen, updateDropdownPosition]);

  // Keep position aligned on viewport resize (important in resizable desktop PWA windows)
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleResize = () => updateDropdownPosition();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [dropdownOpen, updateDropdownPosition]);

  // Ref-based outside pointerdown listener (replaces fragile onBlur setTimeout!)
  // Allows clicking scrollbar, header, or any suggestion via mouse, touchpad, or touch without closing prematurely.
  useEffect(() => {
    if (!dropdownOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (dropdownMenuRef.current?.contains(target)) return;
      if (activeElementRef.current?.contains(target)) return;
      setDropdownOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside, true);
    return () => {
      document.removeEventListener(
        "pointerdown",
        handlePointerDownOutside,
        true
      );
    };
  }, [dropdownOpen]);

  // Scroll highlighted option into view on keyboard navigation
  useEffect(() => {
    if (!dropdownOpen) return;
    const btn = optionButtonRefs.current[highlightedIndex];
    if (btn) {
      btn.scrollIntoView({ block: "nearest" });
    }
  }, [highlightedIndex, dropdownOpen]);

  const resetForms = useCallback(() => {
    setDate(format(new Date(), "yyyy-MM-dd"));
    setTransactionType("expense");
    setExpenseItems([
      {
        id: Date.now(),
        description: "",
        amount: "",
        categoryId: "",
        subcategory: "",
      },
    ]);
    setExpensePaymentMethod(primaryAccountId);
    setExpenseFrequency("regular");
    setIncomeAmount("");
    setIncomeDescription("");
    setIncomeCategory(undefined);
    setIncomeSubcategory(undefined);
    setIncomeCategoryAutoFilled(false);
    setIncomeAutoFilledDescription(undefined);
    setIncomeAccountId(primaryAccountId);
    setTransferAmount("");
    setTransferDescription("");
    setFromAccountId(undefined);
    setToAccountId(undefined);
    setDropdownOpen(false);
    setActiveTarget(null);
  }, [primaryAccountId]);

  // Only initialize/reset form when dialog transitions open or transactionToEdit changes (never mid-typing)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      if (transactionToEdit) {
        setTransactionType(transactionToEdit.type);
        setDate(format(new Date(transactionToEdit.date), "yyyy-MM-dd"));
        if (transactionToEdit.type === "expense") {
          const items =
            transactionToEdit.items && transactionToEdit.items.length > 0
              ? transactionToEdit.items.map((item, index) => ({
                  id: Date.now() + index,
                  description: item.description,
                  amount: String(item.amount),
                  categoryId:
                    item.categoryId ||
                    categories.find(
                      (c) =>
                        c.name === item.category &&
                        (c.type === "expense" || c.type === "bank-expense")
                    )?.id ||
                    "",
                  subcategory: item.subcategory || "",
                }))
              : [
                  {
                    id: Date.now(),
                    description: transactionToEdit.description,
                    amount: String(transactionToEdit.amount),
                    categoryId: transactionToEdit.categoryId || "",
                    subcategory: transactionToEdit.subcategory || "",
                  },
                ];
          setExpenseItems(items);
          const paymentAccountId =
            transactionToEdit.paymentMethod === "cash"
              ? "cash-wallet"
              : transactionToEdit.paymentMethod === "digital"
              ? "digital-wallet"
              : transactionToEdit.accountId;
          setExpensePaymentMethod(paymentAccountId);
          setExpenseFrequency(transactionToEdit.frequency || "regular");
        } else if (transactionToEdit.type === "income") {
          setIncomeAmount(String(transactionToEdit.amount));
          setIncomeDescription(transactionToEdit.description);
          setIncomeCategory(transactionToEdit.categoryId);
          setIncomeSubcategory(transactionToEdit.subcategory);
          setIncomeCategoryAutoFilled(false);
          setIncomeAutoFilledDescription(undefined);
          setIncomeAccountId(transactionToEdit.accountId);
        } else if (transactionToEdit.type === "transfer") {
          setTransferAmount(String(transactionToEdit.amount));
          setTransferDescription(transactionToEdit.description);
          setFromAccountId(transactionToEdit.fromAccountId);
          setToAccountId(transactionToEdit.toAccountId);
        }
      } else {
        resetForms();
      }
      wasOpenRef.current = true;
    } else if (!isOpen) {
      wasOpenRef.current = false;
      setDropdownOpen(false);
      setActiveTarget(null);
    }
  }, [isOpen, transactionToEdit, categories, resetForms]);

  // Fill default account if accounts load right after dialog opened
  useEffect(() => {
    if (isOpen && !transactionToEdit && primaryAccountId) {
      setExpensePaymentMethod((prev) => prev || primaryAccountId);
      setIncomeAccountId((prev) => prev || primaryAccountId);
    }
  }, [isOpen, transactionToEdit, primaryAccountId]);

  const handleExpenseItemChange = (
    index: number,
    field: "description" | "amount" | "categoryId" | "subcategory",
    value: string
  ) => {
    setExpenseItems((prev) => {
      const next = [...prev];
      const current = next[index];
      if (!current) return prev;

      const updated: ExpenseItem = { ...current, [field]: value };

      if (field === "categoryId") {
        updated.subcategory = "";
        updated.categoryAutoFilled = false;
        updated.autoFilledDescription = undefined;
      } else if (field === "subcategory") {
        updated.categoryAutoFilled = false;
        updated.autoFilledDescription = undefined;
      } else if (field === "description" && current.categoryAutoFilled) {
        const trimmed = value.trim();
        const firstSegment = value.split(",")[0].trim().toLowerCase();
        const baseDesc = current.autoFilledDescription || "";
        const divergedFromAutoFill =
          trimmed === "" ||
          (baseDesc !== "" &&
            !firstSegment.startsWith(baseDesc) &&
            !baseDesc.startsWith(firstSegment));

        if (divergedFromAutoFill) {
          updated.categoryId = "";
          updated.subcategory = "";
          updated.categoryAutoFilled = false;
          updated.autoFilledDescription = undefined;
        }
      }

      next[index] = updated;
      return next;
    });
  };

  const addExpenseItem = () => {
    setExpenseItems((prev) => [
      ...prev,
      {
        id: Date.now(),
        description: "",
        amount: "",
        categoryId: "",
        subcategory: "",
      },
    ]);
  };

  const removeExpenseItem = (index: number) => {
    setExpenseItems((prev) =>
      prev.length > 1 ? prev.filter((_, i) => i !== index) : prev
    );
  };

  const handleExpenseAmountBlur = (index: number) => {
    const item = expenseItems[index];
    if (!item || item.amount.trim() === "") return;
    const result = evaluateMath(item.amount);
    if (result !== null) {
      handleExpenseItemChange(index, "amount", String(result));
    }
  };

  const totalExpenseAmount = useMemo(() => {
    return expenseItems.reduce((total, item) => {
      const amount = parseFloat(item.amount);
      return total + (isNaN(amount) ? 0 : amount);
    }, 0);
  }, [expenseItems]);

  const expenseSubcategories = (categoryId: string) => {
    if (!categoryId) return [];
    return categories.find((c) => c.id === categoryId)?.subcategories || [];
  };

  const expenseCategoriesForDropdown = useMemo(() => {
    const filtered = categories.filter(
      (c) => c && (c.type === "expense" || c.type === "bank-expense")
    );

    const nameMap = new Map<string, Category>();
    filtered.forEach((cat) => {
      const name = cat.name.trim();
      const existing = nameMap.get(name);
      if (!existing) {
        nameMap.set(name, cat);
      } else {
        const getPriority = (type: string) =>
          type === "bank-expense" ? 2 : 1;
        if (getPriority(cat.type) > getPriority(existing.type)) {
          nameMap.set(name, cat);
        }
      }
    });

    const allCats = Array.from(nameMap.values());
    const specialBankNames = [
      "hdfc bank",
      "post bank",
      "fed bank",
      "money box",
      "sbi bank",
    ];

    return allCats.sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aIsBank = specialBankNames.some((bn) => aName.includes(bn));
      const bIsBank = specialBankNames.some((bn) => bName.includes(bn));

      if (aIsBank && !bIsBank) return 1;
      if (!aIsBank && bIsBank) return -1;
      return (a.order || 0) - (b.order || 0);
    });
  }, [categories]);

  const incomeSubcategories = useMemo(() => {
    if (!incomeCategory) return [];
    return (
      categories.find((c) => c.id === incomeCategory)?.subcategories || []
    );
  }, [incomeCategory, categories]);

  const incomeDropdownCategories = useMemo(() => {
    return categories.filter((c) => c && c.type === "income");
  }, [categories]);

  const resolveSuggestionCategory = useCallback(
    (
      suggestion: DescriptionSuggestion,
      dropdownCategories: Category[]
    ): { categoryId: string; subcategory: string } => {
      const fallbackCatName =
        suggestion.lastCategoryName?.trim() ||
        categories.find((c) => c.id === suggestion.lastCategoryId)?.name?.trim() ||
        "";

      const matchedCat =
        (suggestion.lastCategoryId
          ? dropdownCategories.find((c) => c.id === suggestion.lastCategoryId)
          : undefined) ||
        (fallbackCatName
          ? dropdownCategories.find(
              (c) =>
                c.name.trim().toLowerCase() === fallbackCatName.toLowerCase()
            )
          : undefined);

      if (!matchedCat) {
        return { categoryId: "", subcategory: "" };
      }

      let matchedSubName = "";
      if (suggestion.lastSubcategory?.trim()) {
        const targetSub = suggestion.lastSubcategory.trim().toLowerCase();
        const matchedSub = matchedCat.subcategories?.find(
          (s) => s.name.trim().toLowerCase() === targetSub
        );
        if (matchedSub) {
          matchedSubName = matchedSub.name;
        }
      }

      return { categoryId: matchedCat.id, subcategory: matchedSubName };
    },
    [categories]
  );

  const applySuggestion = useCallback(
    (suggestion: DescriptionSuggestion) => {
      if (!activeTarget) return;

      const buildUpdatedValue = (currentRaw: string) => {
        const { hasComma, prefix } = parseActiveCommaSegment(currentRaw);
        return hasComma
          ? `${prefix}${suggestion.description}`
          : suggestion.description;
      };

      if (activeTarget.kind === "expense") {
        const idx = activeTarget.index;
        setExpenseItems((prev) => {
          const currentItem = prev[idx];
          if (!currentItem) return prev;

          const { hasComma } = parseActiveCommaSegment(currentItem.description);
          const updatedItems = [...prev];
          const matched = resolveSuggestionCategory(
            suggestion,
            expenseCategoriesForDropdown
          );

          let resolvedCatId = currentItem.categoryId;
          let resolvedSubcat = currentItem.subcategory;
          let isAutoFilled = !!currentItem.categoryAutoFilled;
          let autoDesc = currentItem.autoFilledDescription;

          if (!hasComma) {
            if (matched.categoryId) {
              resolvedCatId = matched.categoryId;
              resolvedSubcat = matched.subcategory;
              isAutoFilled = true;
              autoDesc = suggestion.description.trim().toLowerCase();
            } else if (currentItem.categoryAutoFilled) {
              resolvedCatId = "";
              resolvedSubcat = "";
              isAutoFilled = false;
              autoDesc = undefined;
            }
          } else if (!resolvedCatId && matched.categoryId) {
            resolvedCatId = matched.categoryId;
            resolvedSubcat = matched.subcategory;
            isAutoFilled = true;
            autoDesc = currentItem.description
              .split(",")[0]
              .trim()
              .toLowerCase();
          }

          updatedItems[idx] = {
            ...currentItem,
            description: buildUpdatedValue(currentItem.description),
            categoryId: resolvedCatId,
            subcategory: resolvedSubcat,
            categoryAutoFilled: isAutoFilled,
            autoFilledDescription: autoDesc,
          };
          return updatedItems;
        });
      } else if (activeTarget.kind === "income") {
        const { hasComma } = parseActiveCommaSegment(incomeDescription);
        setIncomeDescription((prev) => buildUpdatedValue(prev));

        const matched = resolveSuggestionCategory(
          suggestion,
          incomeDropdownCategories
        );

        if (!hasComma) {
          if (matched.categoryId) {
            setIncomeCategory(matched.categoryId);
            setIncomeSubcategory(matched.subcategory || undefined);
            setIncomeCategoryAutoFilled(true);
            setIncomeAutoFilledDescription(
              suggestion.description.trim().toLowerCase()
            );
          } else if (incomeCategoryAutoFilled) {
            setIncomeCategory(undefined);
            setIncomeSubcategory(undefined);
            setIncomeCategoryAutoFilled(false);
            setIncomeAutoFilledDescription(undefined);
          }
        } else if (!incomeCategory && matched.categoryId) {
          setIncomeCategory(matched.categoryId);
          setIncomeSubcategory(matched.subcategory || undefined);
          setIncomeCategoryAutoFilled(true);
          setIncomeAutoFilledDescription(
            incomeDescription.split(",")[0].trim().toLowerCase()
          );
        }
      } else if (activeTarget.kind === "transfer") {
        setTransferDescription((prev) => buildUpdatedValue(prev));
      }

      setDropdownOpen(false);
    },
    [
      activeTarget,
      expenseCategoriesForDropdown,
      incomeCategory,
      incomeCategoryAutoFilled,
      incomeDescription,
      incomeDropdownCategories,
      resolveSuggestionCategory,
    ]
  );

  const handleDescriptionFocus = (
    el: HTMLTextAreaElement,
    target: ActiveFieldTarget
  ) => {
    activeElementRef.current = el;
    setActiveTarget(target);
    setDropdownOpen(true);
    requestAnimationFrame(() => {
      updateDropdownPosition();
    });
  };

  const handleDescriptionKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === "Tab") {
      setDropdownOpen(false);
      return;
    }

    if (!dropdownOpen || filteredSuggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredSuggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredSuggestions.length - 1
      );
    } else if (e.key === "Enter" && !e.shiftKey) {
      const chosen = filteredSuggestions[highlightedIndex];
      if (chosen) {
        e.preventDefault();
        applySuggestion(chosen);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setDropdownOpen(false);
    }
  };

  const handleIncomeAmountBlur = () => {
    if (incomeAmount.trim() === "") return;
    const result = evaluateMath(incomeAmount);
    if (result !== null) setIncomeAmount(String(result));
  };

  const handleTransferAmountBlur = () => {
    if (transferAmount.trim() === "") return;
    const result = evaluateMath(transferAmount);
    if (result !== null) setTransferAmount(String(result));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;
    setIsSubmitting(true);

    const transactionDate = date ? new Date(date) : new Date();
    const timezoneOffset = transactionDate.getTimezoneOffset() * 60000;
    const adjustedDate = new Date(transactionDate.getTime() + timezoneOffset);

    try {
      let finalTransactionData: any;
      let finalAmount: number = 0;
      let finalDescription: string = "";

      if (transactionType === "expense") {
        const validItems = expenseItems.filter(
          (item) => item.description && parseFloat(item.amount) > 0
        );
        if (validItems.length === 0)
          throw new Error("No valid expense items to save.");

        finalAmount = validItems.reduce(
          (sum, item) => sum + parseFloat(item.amount),
          0
        );
        const firstItem = validItems[0];
        finalDescription = firstItem.description;
        const categoryDoc = categories.find(
          (c) => c.id === firstItem.categoryId
        );

        finalTransactionData = {
          userId: user.uid,
          date: adjustedDate.toISOString(),
          amount: finalAmount,
          type: "expense",
          description: finalDescription,
          category: categoryDoc?.name || "Uncategorized",
          categoryId: firstItem.categoryId || "",
          subcategory: firstItem.subcategory || "",
          frequency: expenseFrequency,
        };

        if (expensePaymentMethod === "cash-wallet") {
          finalTransactionData.paymentMethod = "cash";
        } else if (expensePaymentMethod === "digital-wallet") {
          finalTransactionData.paymentMethod = "digital";
        } else {
          finalTransactionData.paymentMethod = "online";
          finalTransactionData.accountId = expensePaymentMethod;
        }

        if (validItems.length > 1) {
          finalTransactionData.items = validItems.map((item) => {
            const catDoc = categories.find((c) => c.id === item.categoryId);
            return {
              description: item.description,
              amount: parseFloat(item.amount),
              categoryId: item.categoryId,
              category: catDoc?.name || "Uncategorized",
              subcategory: item.subcategory,
            };
          });
        }
      } else if (transactionType === "income") {
        const categoryDoc = categories.find((c) => c.id === incomeCategory);
        finalAmount = parseFloat(incomeAmount);
        finalDescription = incomeDescription;
        finalTransactionData = {
          userId: user.uid,
          date: adjustedDate.toISOString(),
          description: finalDescription,
          amount: finalAmount,
          type: "income",
          category: categoryDoc?.name || "Uncategorized",
          categoryId: incomeCategory,
          subcategory: incomeSubcategory || "",
          paymentMethod: "online",
          accountId: incomeAccountId,
        };
      } else if (transactionType === "transfer") {
        if (fromAccountId === toAccountId) {
          throw new Error("From and To accounts cannot be the same.");
        }
        finalAmount = parseFloat(transferAmount);
        finalDescription = transferDescription;
        finalTransactionData = {
          userId: user.uid,
          date: adjustedDate.toISOString(),
          description: finalDescription,
          amount: finalAmount,
          type: "transfer",
          fromAccountId: fromAccountId,
          toAccountId: toAccountId,
        };
      }

      if (isEditMode) {
        const txRef = doc(db, "transactions", transactionToEdit.id);
        if (
          transactionType === "expense" &&
          (expensePaymentMethod === "cash-wallet" ||
            expensePaymentMethod === "digital-wallet")
        ) {
          finalTransactionData.accountId = deleteField();
        }
        if (transactionType === "expense" && expenseItems.length <= 1) {
          finalTransactionData.items = deleteField();
        }
        await updateDoc(txRef, finalTransactionData);
        if (transactionToEdit.loanTransactionId) {
          const loansQuery = query(
            collection(db, "loans"),
            where("userId", "==", user.uid)
          );
          const loansSnapshot = await getDocs(loansQuery);
          for (const loanDoc of loansSnapshot.docs) {
            const loan = loanDoc.data() as Loan;
            if (
              loan.transactions.some(
                (lt) => lt.id === transactionToEdit.loanTransactionId
              )
            ) {
              const updatedLoanTransactions = loan.transactions.map((lt) => {
                if (lt.id === transactionToEdit.loanTransactionId) {
                  return {
                    ...lt,
                    date: adjustedDate.toISOString(),
                    amount: finalAmount,
                    description: finalDescription,
                    accountId:
                      transactionType === "transfer"
                        ? transactionToEdit.type === "transfer"
                          ? loan.type === "taken"
                            ? lt.type === "loan"
                              ? finalTransactionData.toAccountId
                              : finalTransactionData.fromAccountId
                            : lt.type === "loan"
                            ? finalTransactionData.fromAccountId
                            : finalTransactionData.toAccountId
                          : lt.accountId
                        : transactionType === "income"
                        ? incomeAccountId
                        : expensePaymentMethod,
                  };
                }
                return lt;
              });
              await updateDoc(loanDoc.ref, {
                transactions: updatedLoanTransactions,
              });
              break;
            }
          }
        }
        toast({
          title: `${
            transactionType.charAt(0).toUpperCase() + transactionType.slice(1)
          } updated.`,
        });
      } else {
        await addDoc(collection(db, "transactions"), finalTransactionData);
        toast({
          title: `${
            transactionType.charAt(0).toUpperCase() + transactionType.slice(1)
          } added.`,
        });
      }
      onOpenChange(false);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Submission Failed",
        description: error.message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const bankAccounts = accountData.filter(
    (acc) => acc.id !== "cash-wallet" && acc.id !== "digital-wallet"
  );

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        onInteractOutside={(e) => e.preventDefault()}
        className="sm:max-w-4xl"
      >
        <div ref={dialogContainerRef} className="relative">
          <DialogHeader>
            <DialogTitle>
              {isEditMode ? "Edit" : "Add New"} Transaction
            </DialogTitle>
            <DialogDescription>
              Record a new income, expense, or transfer.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="mt-4">
            <Tabs
              value={transactionType}
              onValueChange={(value) => {
                setTransactionType(value as Transaction["type"]);
                setDropdownOpen(false);
              }}
            >
              <TabsList
                className={cn(
                  "grid w-full grid-cols-3",
                  isEditMode && "hidden"
                )}
              >
                <TabsTrigger value="expense">Expense</TabsTrigger>
                <TabsTrigger value="income">Income</TabsTrigger>
                <TabsTrigger value="transfer">Transfer</TabsTrigger>
              </TabsList>

              <div className="py-4">
                <TabsContent value="expense" className="mt-0 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="date-expense">Date</Label>
                      <Input
                        id="date-expense"
                        name="date"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        className="bg-white dark:bg-card"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="account-expense">Payment Method</Label>
                      <Select
                        name="account"
                        required
                        value={expensePaymentMethod}
                        onValueChange={setExpensePaymentMethod}
                      >
                        <SelectTrigger
                          id="account-expense"
                          className="bg-white dark:bg-card"
                        >
                          <SelectValue placeholder="Select method" />
                        </SelectTrigger>
                        <SelectContent>
                          {accountData.map((acc) => (
                            <SelectItem key={acc.id} value={acc.id}>
                              {acc.name} ({formatCurrency(acc.balance)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="frequency-expense">Frequency</Label>
                      <Select
                        name="frequency"
                        required
                        value={expenseFrequency}
                        onValueChange={(v: "regular" | "occasional") =>
                          setExpenseFrequency(v)
                        }
                      >
                        <SelectTrigger
                          id="frequency-expense"
                          className="bg-white dark:bg-card"
                        >
                          <SelectValue placeholder="Select frequency" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="regular">Regular</SelectItem>
                          <SelectItem value="occasional">Occasional</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div
                    className="max-h-[20rem] overflow-y-auto pr-2 space-y-3 -mr-2"
                    onScroll={() => {
                      if (dropdownOpen) updateDropdownPosition();
                    }}
                  >
                    {expenseItems.map((item, index) => (
                      <React.Fragment key={item.id}>
                        <div className="relative p-2 border-b flex items-start sm:items-end gap-2">
                          <div className="flex items-center h-9 mt-1 sm:mt-0">
                            {index === expenseItems.length - 1 ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={addExpenseItem}
                                className="h-9 w-9 text-muted-foreground hover:text-foreground"
                              >
                                <Plus className="h-4 w-4" />
                              </Button>
                            ) : (
                              <div className="w-9 h-9" />
                            )}
                          </div>
                          <div className="grid grid-cols-12 gap-x-3 gap-y-2 items-end flex-1">
                            <div className="col-span-12 sm:col-span-4 md:col-span-3 space-y-1">
                              <Textarea
                                rows={1}
                                id={`description-expense-${index}`}
                                value={item.description}
                                onFocus={(e) =>
                                  handleDescriptionFocus(e.currentTarget, {
                                    kind: "expense",
                                    index,
                                  })
                                }
                                onKeyDown={handleDescriptionKeyDown}
                                onChange={(e) => {
                                  activeElementRef.current = e.currentTarget;
                                  setActiveTarget({ kind: "expense", index });
                                  setDropdownOpen(true);
                                  handleExpenseItemChange(
                                    index,
                                    "description",
                                    e.target.value
                                  );
                                }}
                                placeholder="Description"
                                required
                                autoComplete="off"
                                className="text-sm bg-white dark:bg-input"
                              />
                            </div>
                            <div className="col-span-6 sm:col-span-3 md:col-span-2 space-y-1">
                              <Input
                                id={`amount-expense-${index}`}
                                value={item.amount}
                                onChange={(e) =>
                                  handleExpenseItemChange(
                                    index,
                                    "amount",
                                    e.target.value
                                  )
                                }
                                onBlur={() => handleExpenseAmountBlur(index)}
                                placeholder="Amount"
                                required
                                className="hide-number-arrows text-sm bg-white dark:bg-input"
                              />
                            </div>
                            <div className="col-span-6 sm:col-span-5 md:col-span-3 space-y-1">
                              <Select
                                key={`cat-${item.id}-${item.categoryId || "empty"}`}
                                value={item.categoryId}
                                onValueChange={(value) =>
                                  handleExpenseItemChange(
                                    index,
                                    "categoryId",
                                    value
                                  )
                                }
                              >
                                <SelectTrigger
                                  id={`category-expense-${index}`}
                                  className="text-sm bg-white dark:bg-input"
                                >
                                  <SelectValue placeholder="Category" />
                                </SelectTrigger>
                                <SelectContent>
                                  {expenseCategoriesForDropdown.map((cat) => (
                                    <SelectItem key={cat.id} value={cat.id}>
                                      {cat.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-10 sm:col-span-11 md:col-span-3 space-y-1">
                              <Select
                                key={`sub-${item.id}-${item.categoryId || "empty"}-${item.subcategory || "empty"}`}
                                value={item.subcategory}
                                onValueChange={(value) =>
                                  handleExpenseItemChange(
                                    index,
                                    "subcategory",
                                    value
                                  )
                                }
                                disabled={
                                  !item.categoryId ||
                                  expenseSubcategories(item.categoryId)
                                    .length === 0
                                }
                              >
                                <SelectTrigger
                                  id={`subcategory-expense-${index}`}
                                  className="text-sm bg-white dark:bg-input"
                                >
                                  <SelectValue placeholder="Sub-category" />
                                </SelectTrigger>
                                <SelectContent>
                                  {expenseSubcategories(item.categoryId).map(
                                    (sub) => (
                                      <SelectItem key={sub.id} value={sub.name}>
                                        {sub.name}
                                      </SelectItem>
                                    )
                                  )}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-2 sm:col-span-1 flex items-center justify-end gap-1">
                              {expenseItems.length > 1 && (
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-9 w-9"
                                    >
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="z-[110]">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>
                                        Remove Item?
                                      </AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Are you sure you want to remove &quot;
                                        {item.description || "this item"}&quot;
                                        from the transaction?
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel type="button">
                                        Cancel
                                      </AlertDialogCancel>
                                      <AlertDialogAction
                                        type="button"
                                        onClick={() => removeExpenseItem(index)}
                                        className="bg-destructive hover:bg-destructive/90"
                                      >
                                        Remove
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              )}
                              {index === expenseItems.length - 1 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={addExpenseItem}
                                  className="h-9 w-9"
                                >
                                  <Plus className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    ))}
                  </div>

                  <div className="flex justify-end items-center pt-2">
                    <div className="font-bold text-lg text-right font-mono tabular-nums">
                      Total: {formatCurrency(totalExpenseAmount)}
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="income" className="mt-0 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="date-income">Date</Label>
                      <Input
                        id="date-income"
                        name="date-income"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        className="bg-white dark:bg-input"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="account-income">Bank Account</Label>
                      <Select
                        value={incomeAccountId}
                        onValueChange={setIncomeAccountId}
                        required
                      >
                        <SelectTrigger
                          id="account-income"
                          className="bg-white dark:bg-input"
                        >
                          <SelectValue placeholder="Select account" />
                        </SelectTrigger>
                        <SelectContent>
                          {bankAccounts.map((acc) => (
                            <SelectItem key={acc.id} value={acc.id}>
                              {acc.name} ({formatCurrency(acc.balance)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Textarea
                        id="description-income"
                        value={incomeDescription}
                        onFocus={(e) =>
                          handleDescriptionFocus(e.currentTarget, {
                            kind: "income",
                          })
                        }
                        onKeyDown={handleDescriptionKeyDown}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          activeElementRef.current = e.currentTarget;
                          setActiveTarget({ kind: "income" });
                          setDropdownOpen(true);
                          setIncomeDescription(nextVal);
                          if (incomeCategoryAutoFilled) {
                            const trimmed = nextVal.trim();
                            const firstSegment = nextVal
                              .split(",")[0]
                              .trim()
                              .toLowerCase();
                            const baseDesc = incomeAutoFilledDescription || "";
                            const diverged =
                              trimmed === "" ||
                              (baseDesc !== "" &&
                                !firstSegment.startsWith(baseDesc) &&
                                !baseDesc.startsWith(firstSegment));
                            if (diverged) {
                              setIncomeCategory(undefined);
                              setIncomeSubcategory(undefined);
                              setIncomeCategoryAutoFilled(false);
                              setIncomeAutoFilledDescription(undefined);
                            }
                          }
                        }}
                        placeholder="Description"
                        required
                        autoComplete="off"
                        className="bg-white dark:bg-input"
                      />
                    </div>
                    <div className="space-y-2">
                      <Input
                        id="amount-income"
                        value={incomeAmount}
                        onChange={(e) => setIncomeAmount(e.target.value)}
                        onBlur={handleIncomeAmountBlur}
                        placeholder="Amount"
                        required
                        className="hide-number-arrows bg-white dark:bg-input"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Select
                        key={`income-cat-${incomeCategory || "empty"}`}
                        value={incomeCategory || ""}
                        onValueChange={(value) => {
                          setIncomeCategory(value);
                          setIncomeSubcategory(undefined);
                          setIncomeCategoryAutoFilled(false);
                          setIncomeAutoFilledDescription(undefined);
                        }}
                      >
                        <SelectTrigger
                          id="category-income"
                          className="bg-white dark:bg-input"
                        >
                          <SelectValue placeholder="Category" />
                        </SelectTrigger>
                        <SelectContent>
                          {incomeDropdownCategories.map(
                            (cat) =>
                              cat && (
                                <SelectItem key={cat.id} value={cat.id}>
                                  {cat.name}
                                </SelectItem>
                              )
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Select
                        key={`income-sub-${incomeCategory || "empty"}-${incomeSubcategory || "empty"}`}
                        value={incomeSubcategory || ""}
                        onValueChange={(value) => {
                          setIncomeSubcategory(value);
                          setIncomeCategoryAutoFilled(false);
                          setIncomeAutoFilledDescription(undefined);
                        }}
                        disabled={
                          !incomeCategory || incomeSubcategories.length === 0
                        }
                      >
                        <SelectTrigger
                          id="subcategory-income"
                          className="bg-white dark:bg-input"
                        >
                          <SelectValue placeholder="Sub-category" />
                        </SelectTrigger>
                        <SelectContent>
                          {incomeSubcategories.map((sub) => (
                            <SelectItem key={sub.id} value={sub.name}>
                              {sub.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="transfer" className="mt-0 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="date-transfer">Date</Label>
                      <Input
                        id="date-transfer"
                        name="date-transfer"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        className="bg-white dark:bg-input"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="description-transfer">Description</Label>
                      <Textarea
                        id="description-transfer"
                        value={transferDescription}
                        onFocus={(e) =>
                          handleDescriptionFocus(e.currentTarget, {
                            kind: "transfer",
                          })
                        }
                        onKeyDown={handleDescriptionKeyDown}
                        onChange={(e) => {
                          activeElementRef.current = e.currentTarget;
                          setActiveTarget({ kind: "transfer" });
                          setDropdownOpen(true);
                          setTransferDescription(e.target.value);
                        }}
                        placeholder="Description"
                        autoComplete="off"
                        className="bg-white dark:bg-input"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="amount-transfer">Amount</Label>
                      <Input
                        id="amount-transfer"
                        value={transferAmount}
                        onChange={(e) => setTransferAmount(e.target.value)}
                        onBlur={handleTransferAmountBlur}
                        placeholder="Amount"
                        required
                        className="hide-number-arrows bg-white dark:bg-input"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="fromAccount-transfer">From</Label>
                      <Select
                        value={fromAccountId}
                        onValueChange={setFromAccountId}
                        required
                      >
                        <SelectTrigger
                          id="fromAccount-transfer"
                          className="bg-white dark:bg-input"
                        >
                          <SelectValue placeholder="From..." />
                        </SelectTrigger>
                        <SelectContent>
                          {accountData.map((acc) => (
                            <SelectItem key={acc.id} value={acc.id}>
                              {acc.name} ({formatCurrency(acc.balance)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="toAccount-transfer">To</Label>
                      <Select
                        value={toAccountId}
                        onValueChange={setToAccountId}
                        required
                      >
                        <SelectTrigger
                          id="toAccount-transfer"
                          className="bg-white dark:bg-input"
                        >
                          <SelectValue placeholder="To..." />
                        </SelectTrigger>
                        <SelectContent>
                          {accountData.map((acc) => (
                            <SelectItem key={acc.id} value={acc.id}>
                              {acc.name} ({formatCurrency(acc.balance)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </TabsContent>
              </div>
            </Tabs>
            <DialogFooter>
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={isSubmitting}>
                {isEditMode ? "Save Changes" : "Add Transaction"}
              </Button>
            </DialogFooter>
          </form>

          {/* Floating Description Autocomplete Suggestions Menu */}
          {dropdownOpen &&
            dropdownCoords &&
            filteredSuggestions.length > 0 && (
              <div
                ref={dropdownMenuRef}
                style={{
                  ...(dropdownCoords.top !== undefined
                    ? { top: dropdownCoords.top }
                    : { bottom: dropdownCoords.bottom }),
                  left: dropdownCoords.left,
                  width: dropdownCoords.width,
                  maxHeight: dropdownCoords.maxHeight,
                }}
                onPointerDown={(e) => {
                  // Prevent Radix Dialog dismissable layer from interfering
                  e.stopPropagation();
                }}
                className="pointer-events-auto absolute z-[130] flex flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl ring-1 ring-border"
              >
                <div className="flex flex-shrink-0 items-center justify-between border-b bg-muted/40 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground select-none">
                  <span className="inline-flex items-center gap-1">
                    <History className="h-3 w-3 text-primary" />
                    {activeSegmentInfo.hasComma
                      ? "Next Item Suggestions"
                      : "Saved Descriptions"}
                  </span>
                  <span>
                    {filteredSuggestions.length} match
                    {filteredSuggestions.length === 1 ? "" : "es"}
                  </span>
                </div>
                <div
                  role="listbox"
                  className="overflow-y-auto divide-y divide-border/50 py-1"
                >
                  {filteredSuggestions.map((suggestion, sIdx) => {
                    const isHighlighted = sIdx === highlightedIndex;
                    const hasCategory = !!suggestion.lastCategoryName;
                    const hasSubcategory = !!suggestion.lastSubcategory;

                    return (
                      <button
                        key={suggestion.normalized}
                        ref={(el) => {
                          optionButtonRefs.current[sIdx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseDown={(e) => {
                          // Prevent textarea blur on desktop mouse click
                          e.preventDefault();
                        }}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          applySuggestion(suggestion);
                        }}
                        onMouseEnter={() => setHighlightedIndex(sIdx)}
                        className={cn(
                          "flex w-full cursor-pointer flex-col items-start gap-0.5 px-3 py-2 text-left transition-colors focus:outline-none",
                          isHighlighted
                            ? "bg-primary/10 text-primary"
                            : "hover:bg-muted/60 text-foreground"
                        )}
                      >
                        <span className="w-full text-xs font-medium leading-snug break-words">
                          {suggestion.description}
                        </span>
                        {(hasCategory || hasSubcategory) && (
                          <span className="w-full text-[11px] leading-tight text-muted-foreground break-words">
                            {hasCategory && (
                              <span>{suggestion.lastCategoryName}</span>
                            )}
                            {hasCategory && hasSubcategory && (
                              <span className="mx-1 text-muted-foreground/60">
                                /
                              </span>
                            )}
                            {hasSubcategory && (
                              <span className="font-medium text-foreground/80">
                                {suggestion.lastSubcategory}
                              </span>
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
