# SPDX-License-Identifier: GPL-3.0-or-later
# make setup once, then make test and make package. Nothing here talks to an FM-1.
BASE := fm1-base
PYTHON := $(BASE)/.venv/bin/python
BUILD := $(PYTHON) $(BASE)/tools/build.py .

# only the toolchain pinned in fm1-base/tools/toolchain.lock, never another one found on the machine
unexport JIELI_TOOLCHAIN AC79_SDK FM1B_TOOLCHAIN JIELI_DOCKER

.PHONY: setup simulator test package clean

setup:              ## fetch the pinned toolchain into fm1-base/.toolchain, each download checked by hash
	git submodule update --init --recursive $(BASE)
	$(BASE)/tools/setup_toolchain.sh --only uv,jieli,ac79-sdk,python

simulator:          ## build/host/strudelino_host
	$(BUILD) --host

test: simulator     ## every test, with the firmware running in the simulator
	$(PYTHON) -m unittest discover -s tests -v

package:            ## build/strudelino.fwsc; fails past the RAM or flash limits, or without the update loader
	$(BUILD)
	$(PYTHON) tools/check_package.py build/strudelino.fwsc build/loader/ota.bin

clean:
	rm -rf build
