/**
 * os-release as each system ships it (2.1.3-beta.23, aicc_planning#464), for
 * the tests of what a probe reads of a machine's system.
 */
/** Each file's text, as the system writes it. */
export const OS_RELEASE = {
  rocky: [
    'NAME="Rocky Linux"', 'VERSION="9.5 (Blue Onyx)"', 'ID="rocky"', 'ID_LIKE="rhel centos fedora"', 'VERSION_ID="9.5"',
    'PLATFORM_ID="platform:el9"', 'PRETTY_NAME="Rocky Linux 9.5 (Blue Onyx)"', 'ANSI_COLOR="0;32"', 'LOGO="fedora-logo-icon"',
    'CPE_NAME="cpe:/o:rocky:rocky:9::baseos"', 'HOME_URL="https://rockylinux.org/"', '',
  ].join('\n'),
  ubuntu: [
    'PRETTY_NAME="Ubuntu 22.04.4 LTS"', 'NAME="Ubuntu"', 'VERSION_ID="22.04"', 'VERSION="22.04.4 LTS (Jammy Jellyfish)"',
    'VERSION_CODENAME=jammy', 'ID=ubuntu', 'ID_LIKE=debian', 'HOME_URL="https://www.ubuntu.com/"', 'UBUNTU_CODENAME=jammy', '',
  ].join('\n'),
  debian: [
    'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"', 'NAME="Debian GNU/Linux"', 'VERSION_ID="12"', 'VERSION="12 (bookworm)"',
    'VERSION_CODENAME=bookworm', 'ID=debian', 'HOME_URL="https://www.debian.org/"', '',
  ].join('\n'),
  fedora: [
    'NAME="Fedora Linux"', 'VERSION="41 (Workstation Edition)"', 'RELEASE_TYPE=stable', 'ID=fedora', 'VERSION_ID=41',
    'PRETTY_NAME="Fedora Linux 41 (Workstation Edition)"', 'VARIANT_ID=workstation', '',
  ].join('\r\n'),
  arch: ['NAME="Arch Linux"', 'PRETTY_NAME="Arch Linux"', 'ID=arch', 'BUILD_ID=rolling', 'ANSI_COLOR="38;2;23;147;209"', ''].join('\n'),
}
