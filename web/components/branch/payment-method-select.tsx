"use client";

import { createElement } from "react";
import { CustomSelect } from "../ui/custom-select";
import { bookForPaymentMethod, type Direction, type PaymentMethod } from "../../features/workspace/payment-routing";
import type { Book } from "../../features/workspace/branch-books";

export function PaymentMethodSelect({method, direction, allowedBooks, onChange}: {
  method: PaymentMethod;
  direction: Direction;
  allowedBooks: readonly Book[];
  onChange: (method: PaymentMethod, book: Book) => void;
}) {
  const options = [
    {value:"cash",label:"Cash - Cash Book"},
    {value:"transfer",label:"Bank transfer - Bank Book"},
    {value:"card",label:"Card - Bank Book"},
    ...(direction === "out" ? [{value:"cheque",label:"Cheque payment - Bank Book"}] : []),
  ].filter(option => {
    const route = bookForPaymentMethod(option.value as PaymentMethod,direction);
    return route && allowedBooks.includes(route.book);
  });
  return createElement(CustomSelect, {
    variant:"form", ariaLabel:"Payment method", value:method, options,
    onChange:(value:string) => {
      if (!options.some(option=>option.value===value)) return;
      const route=bookForPaymentMethod(value as PaymentMethod,direction);
      if(route) onChange(value as PaymentMethod,route.book);
    },
  });
}
