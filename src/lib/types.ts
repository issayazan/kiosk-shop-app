export type UnitType = 'piece' | 'bulk'
export type BaseUnit = 'piece' | 'liter' | 'gram'

export interface PriceGroup {
  id: string
  name: string
  price: number
  sort_order: number
}

export interface SaleUnit {
  id: string
  product_id: string
  name: string
  factor: number
  sale_price: number
  is_default: boolean
  sort_order: number
}

export interface Product {
  id: string
  name: string
  price_group_id: string | null
  unit_type: UnitType
  base_unit: BaseUnit
  stock_base: number
  avg_cost_base: number
  cost_entered: boolean
  allow_negative: boolean
  sales_rank: number
  product_sale_units: SaleUnit[]
}

export interface CartLine {
  key: string
  product: Product
  unit: SaleUnit
  qty: number
}

export interface Customer {
  customer_id: string
  name: string
  balance: number
}
