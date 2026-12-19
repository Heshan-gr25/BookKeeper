import { describe, expect, it, vi } from "vitest";
import { PaymentMethodSelect } from "../components/branch/payment-method-select";

describe("payment method control", () => {
  it("offers cheque payments only for outgoing entries", () => {
    const incoming=PaymentMethodSelect({method:"cash",direction:"in",allowedBooks:["cash","bank"],onChange:vi.fn()});
    expect(incoming.props.options.map(o=>typeof o==="string"?o:o.value)).not.toContain("cheque");
    const onChange=vi.fn();
    const outgoing=PaymentMethodSelect({method:"cash",direction:"out",allowedBooks:["cash","bank"],onChange});
    outgoing.props.onChange("cheque");
    expect(onChange).toHaveBeenCalledWith("cheque","bank");
  });
  it("keeps card/transfer routing and filters forbidden books", () => {
    const onChange=vi.fn();
    const control=PaymentMethodSelect({method:"cash",direction:"out",allowedBooks:["cash","bank"],onChange});
    control.props.onChange("card");
    expect(onChange).toHaveBeenCalledWith("card","bank");
    const restricted=PaymentMethodSelect({method:"cash",direction:"out",allowedBooks:["cash"],onChange});
    expect(restricted.props.options).toHaveLength(1);
    onChange.mockClear();restricted.props.onChange("card");expect(onChange).not.toHaveBeenCalled();
  });
});
