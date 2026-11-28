# Book-Keeper: Frontend Structure

## Overview

This document defines the Next.js frontend architecture for Book-Keeper, a multi-tenant SaaS accounting platform for Sri Lanka.

---

## Project Structure

```
web/
├── app/                       # App Router (Next.js 14+)
│   ├── api/                   # API routes (server actions)
│   │   ├── auth/
│   │   │   └── route.ts       # Login, OTP, etc.
│   │   └── journals/
│   │       └── route.ts       # Journal CRUD
│   ├── (auth)/
│   │   ├── login/
│   │   │   └── page.tsx       # Login page
│   │   ├── reset/
│   │   │   └── page.tsx       # Password reset
│   │   └── layout.tsx         # Auth layout (no sidebar)
│   ├── (dashboard)/
│   │   ├── dashboard/
│   │   │   └── page.tsx       # Main dashboard
│   │   ├── layout.tsx         # Dashboard layout with sidebar
│   │   └── navigation.tsx     # Sidebar navigation
│   ├── journals/
│   │   ├── page.tsx           # Journal list
│   │   ├── create/
│   │   │   └── page.tsx       # Create journal
│   │   └── [id]/
│   │       └── page.tsx       # View/edit journal
│   ├── invoices/
│   │   ├── page.tsx           # Invoice list
│   │   ├── create/
│   │   │   └── page.tsx       # Create invoice
│   │   └── [id]/
│   │       └── page.tsx       # View/edit invoice
│   ├── reports/
│   │   ├── trial-balance/
│   │   │   └── page.tsx
│   │   ├── profit-loss/
│   │   │   └── page.tsx
│   │   └── balance-sheet/
│   │       └── page.tsx
│   ├── settings/
│   │   ├── account/
│   │   ├── branch/
│   │   └── team/
│   ├── api/
│   │   └── ...                # Client-side API calls
│   ├── layout.tsx             # Root layout
│   └── page.tsx               # Root page redirect
├── components/                # Reusable UI components
│   ├── ui/                    # Base components (button, input, card)
│   │   ├── button.tsx
│   │   ├── input.tsx
│   │   ├── card.tsx
│   │   ├── select.tsx
│   │   ├── table.tsx
│   │   ├── dialog.tsx
│   │   └── form-fields.tsx
│   ├── layout/
│   │   ├── sidebar.tsx
│   │   ├── header.tsx
│   │   ├── navigation-menu.tsx
│   │   └── mobile-nav.tsx
│   ├── forms/
│   │   ├── journal-form.tsx
│   │   ├── invoice-form.tsx
│   │   ├── customer-form.tsx
│   │   └── validation.tsx
│   ├── charts/
│   │   ├── balance-chart.tsx
│   │   ├── income-expense-chart.tsx
│   │   └── transaction-timeline.tsx
│   ├── data/
│   │   ├── transaction-table.tsx
│   │   ├── customer-list.tsx
│   │   └── account-balance-card.tsx
│   ├── dialogs/
│   │   ├── delete-confirm.tsx
│   │   ├── export-dialog.tsx
│   │   └── settings-dialog.tsx
│   ├── ui/
│   │   ├── empty-state.tsx
│   │   ├── error-state.tsx
│   │   └── loading-spinner.tsx
│   └── providers/
│       ├── auth-provider.tsx
│       ├── theme-provider.tsx
│       └── query-provider.tsx
├── hooks/
│   ├── use-auth.ts            # Authentication hooks
│   ├── use-tenant.ts          # Tenant context hooks
│   ├── use-api.ts             # API client hooks
│   ├── use-pagination.ts      # Pagination hooks
│   └── use-media-query.ts     # Responsive hooks
├── lib/
│   ├── api/
│   │   ├── client.ts          # API client
│   │   ├── auth.ts            # Auth endpoints
│   │   ├── journals.ts        # Journal endpoints
│   │   └── invoices.ts        # Invoice endpoints
│   ├── db/
│   │   └── types.ts           # Database types
│   ├── utils/
│   │   ├── format.ts          # Formatting utilities
│   │   ├── validation.ts      # Validation schemas
│   │   ├── currency.ts        # Currency formatting
│   │   └── date.ts            # Date utilities
│   ├── constants/
│   │   ├── roles.ts           # User roles
│   │   ├── status.ts          # Entry states
│   │   └── currency.ts        # Currency config
│   ├── config.ts              # App configuration
│   └── query-client.ts        # React Query setup
├── store/
│   ├── auth-store.ts          # Zustand store for auth
│   ├── journal-store.ts       # Journal state
│   └── app-store.ts           # Global app state
├── styles/
│   ├── globals.css            # Global styles
│   └── variables.css          # CSS variables
├── types/
│   ├── api/
│   │   ├── auth.d.ts
│   │   ├── journal.d.ts
│   │   └── invoice.d.ts
│   ├── ui/
│   │   ├── button.d.ts
│   │   └── form.d.ts
│   └── index.d.ts             # Type definitions
├── public/
│   ├── images/
│   ├── icons/
│   ├── fonts/
│   └── robots.txt
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

---

## Core Components

### 1. Layout Components

#### Root Layout (`app/layout.tsx`)

```tsx
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'] })

export const metadata = {
  title: 'Book-Keeper',
  description: 'Multi-tenant accounting platform for Sri Lanka',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <Provider>
          {children}
        </Provider>
      </body>
    </html>
  )
}
```

#### Dashboard Layout (`app/(dashboard)/layout.tsx`)

```tsx
import { Sidebar } from '@/components/layout/sidebar'
import { Header } from '@/components/layout/header'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex h-screen bg-background">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  )
}
```

### 2. Authentication Provider (`components/providers/auth-provider.tsx`)

```tsx
'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api/client'

interface User {
  id: string
  email: string
  role: string
  tenant_id: string
}

interface AuthContextType {
  user: User | null
  login: (email: string, password: string) => Promise<void>
  logout: () => void
  isAuthenticated: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(null)

  useEffect(() => {
    const storedToken = localStorage.getItem('access_token')
    if (storedToken) {
      setToken(storedToken)
      apiClient.defaults.headers.common['Authorization'] = `Bearer ${storedToken}`
    }
  }, [])

  const login = async (email: string, password: string) => {
    const response = await apiClient.post('/auth/login', { email, password })
    const { access_token, user } = response.data

    setToken(access_token)
    setUser(user)
    localStorage.setItem('access_token', access_token)
    apiClient.defaults.headers.common['Authorization'] = `Bearer ${access_token}`
  }

  const logout = () => {
    setToken(null)
    setUser(null)
    localStorage.removeItem('access_token')
    delete apiClient.defaults.headers.common['Authorization']
  }

  return (
    <AuthContext.Provider value={{ user, login, logout, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}
```

### 3. API Client (`lib/api/client.ts`)

```typescript
import axios from 'axios'

const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080/api/v1',
  timeout: 30000,
})

// Request interceptor for adding auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    config.headers['X-Tenant-ID'] = getTenantId()
    return config
  },
  (error) => Promise.reject(error)
)

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('access_token')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export { apiClient }
```

### 4. Journal Form Component (`components/forms/journal-form.tsx`)

```tsx
'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zud'
import { JournalFormValues } from '@/types/ui/form'
import { journalSchema } from '@/lib/utils/validation'
import { useCreateJournal } from '@/hooks/use-journals'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { LineItems } from '@/components/forms/line-items'

export function JournalForm() {
  const [openBalances, setOpenBalances] = useState<{ [key: string]: number }>({})

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<JournalFormValues>({
    resolver: zodResolver(journalSchema),
    defaultValues: {
      date: new Date().toISOString().split('T')[0],
      description: '',
      lineItems: [{ account_id: '', debit_credit: 'debit', amount: 0 }],
    }
  })

  const createJournal = useCreateJournal()

  const onSubmit = async (data: JournalFormValues) => {
    // Validate debit = credit
    const totalDebit = data.lineItems.reduce((sum, item) => 
      item.debit_credit === 'debit' ? sum + item.amount : sum, 0)
    const totalCredit = data.lineItems.reduce((sum, item) => 
      item.debit_credit === 'credit' ? sum + item.amount : sum, 0)

    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      alert('Journal must be balanced (debits = credits)')
      return
    }

    try {
      await createJournal.mutateAsync(data)
      // Reset form on success
    } catch (error) {
      console.error('Failed to create journal:', error)
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <div>
        <Label htmlFor="date">Date</Label>
        <Input
          id="date"
          type="date"
          {...register('date')}
          defaultValue={new Date().toISOString().split('T')[0]}
        />
      </div>

      <div>
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          placeholder="Transaction description..."
          {...register('description')}
        />
      </div>

      <LineItems
        register={register}
        watch={watch}
        setValue={setValue}
        errors={errors}
        openBalances={openBalances}
      />

      <Button type="submit" disabled={createJournal.isPending}>
        {createJournal.isPending ? 'Saving...' : 'Save Journal Entry'}
      </Button>
    </form>
  )
}
```

### 5. Server Actions (`app/api/journals/route.ts`)

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { journalsService } from '@/services/journals'
import { getCurrentUser } from '@/lib/auth/server'

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()

    const journal = await journalsService.create({
      tenant_id: user.tenant_id,
      created_by: user.id,
      date: body.date,
      description: body.description,
      line_items: body.line_items,
    })

    return NextResponse.json(journal, { status: 201 })
  } catch (error) {
    console.error('Failed to create journal:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const page = parseInt(searchParams.get('page') || '1')
    const limit = parseInt(searchParams.get('limit') || '20')

    const journals = await journalsService.list(user.tenant_id, { page, limit })

    return NextResponse.json(journals)
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
```

---

## State Management

### Zustand Store (`store/journal-store.ts`)

```typescript
import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'

interface Journal {
  id: string
  date: string
  description: string
  state: 'draft' | 'pending_approval' | 'approved' | 'posted'
  line_items: JournalLineItem[]
}

interface JournalStore {
  journals: Journal[]
  isLoading: boolean
  error: string | null
  fetchJournals: (tenantId: string) => Promise<void>
  createJournal: (journal: Partial<Journal>) => Promise<void>
  clearJournals: () => void
}

export const useJournalStore = create<JournalStore>()(
  devtools(
    persist(
      (set, get) => ({
        journals: [],
        isLoading: false,
        error: null,

        fetchJournals: async (tenantId: string) => {
          set({ isLoading: true, error: null })
          try {
            const response = await fetch(`/api/journals?tenant_id=${tenantId}`)
            const journals = await response.json()
            set({ journals, isLoading: false })
          } catch (error) {
            set({ error: error.message, isLoading: false })
          }
        },

        createJournal: async (journal) => {
          set({ isLoading: true, error: null })
          try {
            const response = await fetch('/api/journals', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(journal),
            })
            const newJournal = await response.json()
            const { journals } = get()
            set({ journals: [...journals, newJournal], isLoading: false })
          } catch (error) {
            set({ error: error.message, isLoading: false })
          }
        },

        clearJournals: () => set({ journals: [], error: null }),
      }),
      { name: 'journal-storage' }
    )
  )
)
```

---

## Types

### API Types (`types/api/journal.ts`)

```typescript
export interface JournalResponse {
  id: string
  tenant_id: string
  date: string
  description: string
  state: 'draft' | 'pending_approval' | 'approved' | 'posted'
  total_debits: number
  total_credits: number
  created_by: string
  created_at: string
  approved_by?: string
  approved_at?: string
  posted_by?: string
  posted_at?: string
  line_items: JournalLineItem[]
}

export interface JournalLineItem {
  account_id: string
  account_code: string
  account_name: string
  amount: number
  debit_credit: 'debit' | 'credit'
}

export interface CreateJournalRequest {
  date: string
  description: string
  line_items: {
    account_id: string
    debit_credit: 'debit' | 'credit'
    amount: number
  }[]
}

export interface JournalListResponse {
  data: JournalResponse[]
  meta: {
    total: number
    page: number
    limit: number
  }
}
```

### Form Types (`types/ui/form.ts`)

```typescript
import { z } from 'zod'

export const journalFormSchema = z.object({
  date: z.date(),
  description: z.string().min(1, 'Description is required'),
  line_items: z.array(z.object({
    account_id: z.string().uuid(),
    debit_credit: z.enum(['debit', 'credit']),
    amount: z.number().positive('Amount must be positive'),
  })).min(1, 'At least one line item is required'),
})

export type JournalFormValues = z.infer<typeof journalFormSchema>
```

---

## Styling

### Tailwind Config (`tailwind.config.ts`)

```typescript
import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: hsl('var(--primary)'),
          foreground: hsl('var(--primary-foreground)'),
        },
        success: {
          DEFAULT: hsl('var(--success)'),
          foreground: hsl('var(--success-foreground)'),
        },
        warning: {
          DEFAULT: hsl('var(--warning)'),
          foreground: hsl('var(--warning-foreground)'),
        },
        destructive: {
          DEFAULT: hsl('var(--destructive)'),
          foreground: hsl('var(--destructive-foreground)'),
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}

export default config
```

### CSS Variables (`styles/variables.css`)

```css
:root {
  --background: 0 0% 100%;
  --foreground: 222.2 84% 4.9%;

  --primary: 221.2 83.2% 53.3%;
  --primary-foreground: 210 40% 98%;

  --success: 142 76.3% 48.2%;
  --success-foreground: 210 40% 98%;

  --warning: 45 100% 50%;
  --warning-foreground: 210 40% 98%;

  --destructive: 0 84.3% 60.2%;
  --destructive-foreground: 210 40% 98%;

  --border: 222.2 84% 90%;
  --input: 222.2 84% 90%;
  --ring: 222.2 84% 50%;
}

.slug {
  --foreground: 0 0% 0%;
  --background: 0 0% 100%;
  --border: 222.2 84% 90%;
  --primary: 221.2 83.2% 53.3%;
}

.dark {
  --background: 222.2 84% 4.9%;
  --foreground: 210 40% 98%;

  --border: 222.2 84% 10%;
  --input: 222.2 84% 10%;
  --ring: 222.2 84% 50%;
}
```

---

## Data Fetching

### React Query Setup (`lib/query-client.ts`)

```typescript
import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      cacheTime: 10 * 60 * 1000, // 10 minutes
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 1,
    },
  },
})
```

### API Hooks (`hooks/use-journals.ts`)

```typescript
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api/client'
import { Journal, JournalListResponse } from '@/types/api/journal'

export function useJournals(tenantId: string, page: number = 1, limit: number = 20) {
  return useQuery<JournalListResponse>({
    queryKey: ['journals', tenantId, page, limit],
    queryFn: async () => {
      const response = await apiClient.get<JournalListResponse>(
        `/journals?tenant_id=${tenantId}&page=${page}&limit=${limit}`
      )
      return response.data
    },
  })
}

export function useCreateJournal() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (journal: Partial<Journal>) => {
      const response = await apiClient.post<Journal>('/journals', journal)
      return response.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['journals'] })
    },
  })
}
```

---

## Testing

### Vitest Config (`vitest.config.ts`)

```typescript
import { defineConfig } from 'vitest/config'
import tsconfigPaths from 'tsconfig-paths'

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setup-tests.ts'],
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
```

### Unit Test Example (`tests/unit/components/button.test.tsx`)

```tsx
import { render, screen, fireEvent } from '@testing-library/react'
import { Button } from '@/components/ui/button'

describe('Button', () => {
  it('renders correctly', () => {
    render(<Button>Click me</Button>)
    expect(screen.getByRole('button')).toBeInTheDocument()
  })

  it('handles click events', () => {
    const handleClick = vi.fn()
    render(<Button onClick={handleClick}>Click me</Button>)

    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })
})
```

---

## Development Commands

### Package.json Scripts

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "next lint",
    "test": "vitest run",
    "test:dev": "vitest",
    "test:coverage": "vitest run --coverage",
    "type-check": "tsc --noEmit",
    "storybook": "storybook dev",
    "build-storybook": "storybook build"
  }
}
```

### Makefile Integration

```makefile
.PHONY: dev dev:backend build test lint format

dev:
	npm run dev

dev:backend:
	@echo "Starting backend..."
	cd ../backend && make run

build:
	npm run build

test:
	npm run test

lint:
	next lint

format:
	npx prettier --write .
```