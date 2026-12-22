/* Lab stand-in for a malicious LD_PRELOAD library. A real one hooks functions such as
   readdir() to hide files and processes; this one only notes that it was loaded. */
#include <stdio.h>
#include <unistd.h>
__attribute__((constructor)) static void loaded(void) {
    FILE *f = fopen("/tmp/.preload-seen", "a");
    if (f) { fprintf(f, "%d\n", (int)getpid()); fclose(f); }
}
