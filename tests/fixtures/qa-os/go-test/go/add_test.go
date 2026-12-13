package fixture

import "testing"

func TestAdd(t *testing.T) {
	if 1+1 != 2 {
		t.Fatal("one plus one is not two")
	}
}
