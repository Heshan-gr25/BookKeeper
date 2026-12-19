package models

// ValidChequeRoutingCodes allows unknown legacy codes while preserving leading zeros.
func ValidChequeRoutingCodes(bank, branch string) bool {
	digits := func(value string, length int) bool {
		if value == "" {
			return true
		}
		if len(value) != length {
			return false
		}
		for _, c := range value {
			if c < '0' || c > '9' {
				return false
			}
		}
		return true
	}
	return digits(bank, 4) && digits(branch, 3)
}
