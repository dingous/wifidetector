#include <assert.h>
#include "../main/csi_source_filter.h"

int main(void)
{
    const uint8_t ap[6] = {2, 1, 2, 3, 4, 5};
    const uint8_t other[6] = {2, 1, 2, 3, 4, 6};
    assert(csi_source_allowed(false, false, 0, other));
    assert(csi_source_allowed(true, true, ap, ap));
    assert(!csi_source_allowed(true, true, ap, other));
    assert(!csi_source_allowed(true, false, ap, ap));
    assert(!csi_source_allowed(true, true, 0, ap));
    assert(!csi_source_allowed(true, true, ap, 0));
    return 0;
}
