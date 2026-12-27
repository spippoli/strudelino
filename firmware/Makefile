# SPDX-License-Identifier: GPL-3.0-or-later
# make setup once, then make test and make package. Nothing here talks to an FM-1.
BASE := fm1-base
PYTHON := $(BASE)/.venv/bin/python
BUILD := $(PYTHON) $(BASE)/tools/build.py .

# only the toolchain pinned in fm1-base/tools/toolchain.lock, never another one found on the machine
unexport JIELI_TOOLCHAIN AC79_SDK FM1B_TOOLCHAIN JIELI_DOCKER

.PHONY: setup simulator test approve-sounds package package-bench release clean

setup:              ## fetch the pinned toolchain into fm1-base/.toolchain, each download checked by hash
	git submodule update --init --recursive $(BASE)
	$(BASE)/tools/setup_toolchain.sh --only uv,jieli,ac79-sdk,python

# The simulator has fm1-base's companion services, so that its --serve mode can stand in for an FM-1 on USB: the
# Library's tests drive it so. The FM-1's package has none of them.
simulator:          ## build/host/strudelino_host
	FM1B_COMPANION=1 $(BUILD) --host

test: simulator     ## every test, with the firmware running in the simulator
	$(PYTHON) -m unittest discover -s tests -v

approve-sounds: simulator   ## keep the new renders of the reference sounds, once the maintainer has approved them
	$(PYTHON) tests/reference_sounds.py approve

package:            ## build/strudelino.fwsc; fails past the RAM or flash limits, or without the update loader
	rm -f build/bench.h
	$(BUILD)
	$(PYTHON) tools/check_package.py build/strudelino.fwsc build/loader/ota.bin

# Only for the checks on the FM-1 (bench/README.md), never for a release: the header turns on the switches of bench.c, and is
# gone when the build ends.
package-bench:      ## build/strudelino-bench.fwsc: as the package, with switches for bench/tell.py
	mkdir -p build
	echo '#define BENCH 1' > build/bench.h
	trap 'rm -f build/bench.h' EXIT; $(BUILD) && \
	$(PYTHON) tools/check_package.py build/strudelino.fwsc build/loader/ota.bin && \
	mv build/strudelino.fwsc build/strudelino-bench.fwsc

# What a firmware-v… tag builds (RELEASING.md): the release's files are in build/release, its notes in build/notes.md.
release:            ## VERSION=X.Y.Z: the package of a version, with that version's identity
	rm -rf build/bench.h build/release
	$(BUILD) --release $(VERSION)
	$(PYTHON) tools/check_package.py build/strudelino-$(VERSION).fwsc build/loader/ota.bin
	$(PYTHON) tools/release.py files $(VERSION)

clean:
	rm -rf build
