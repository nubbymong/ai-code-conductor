/* Probe of lane MACP41 (issue #814): lists each folder named, each in a child
 * of its own with an alarm, and says what the system answered. It is a program
 * no privacy row knows, so launchd starting it shows whether the Mac it runs on
 * guards those folders at all (a hosted runner may not, its system integrity
 * protection being off); the same program over ssh is then comparable.
 *   cc -o b41-reads b41-mac-reads.c;  b41-reads <label> <alarm seconds> <folder>...
 */
#include <dirent.h>
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  const char *home = getenv("HOME");
  for (int i = 3; i < argc; i++) {
    const char *shown = argv[i];
    size_t h = home ? strlen(home) : 0;
    int in_home = h > 0 && strncmp(shown, home, h) == 0;
    pid_t child = fork();
    if (child == 0) {
      alarm((unsigned)atoi(argv[2]));
      DIR *d = opendir(argv[i]);
      if (!d) _exit(errno == EPERM ? 101 : errno == EACCES ? 113 : errno == ENOENT ? 102 : 100);
      int n = 0;
      errno = 0;
      while (readdir(d)) n++;
      _exit(errno == EPERM ? 111 : n > 2 ? 0 : 1);
    }
    int st = 0;
    waitpid(child, &st, 0);
    const char *what = "another end";
    if (WIFSIGNALED(st) && WTERMSIG(st) == SIGALRM) what = "no answer before the alarm";
    else if (WIFEXITED(st)) switch (WEXITSTATUS(st)) {
      case 0: what = "listed"; break;
      case 1: what = "listed, empty"; break;
      case 100: what = "refused, another error"; break;
      case 101: what = "refused at opendir, EPERM (Operation not permitted)"; break;
      case 102: what = "not there"; break;
      case 111: what = "refused at readdir, EPERM"; break;
      case 113: what = "refused, EACCES"; break;
    }
    printf("@@%s %s%s: %s\n", argv[1], in_home ? "~" : "", in_home ? shown + h : shown, what);
    fflush(stdout);
  }
  return 0;
}
