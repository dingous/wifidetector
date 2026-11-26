#ifndef CSI_SOURCE_FILTER_H
#define CSI_SOURCE_FILTER_H

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

/* Fail closed while an AP-only capture has no associated transmitter. */
static inline bool csi_source_allowed(bool required, bool ready,
                                     const uint8_t expected[6],
                                     const uint8_t actual[6])
{
    return !required || (ready && expected && actual &&
                         memcmp(expected, actual, 6) == 0);
}

#endif
