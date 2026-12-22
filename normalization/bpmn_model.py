"""The shapes of a map while it is drawn: the nodes and flows bpmn_observed
builds and mining.export_bpmn writes, and the traces they are built from.

These are the few classes the step map needs of PM4Py, under the same names,
so the map is drawn without loading that library: loading it took two seconds,
drawing the map takes a few hundredths of one, and the viewer draws the map
again after every change to a step (draw_map.py).
"""

from __future__ import annotations

from enum import Enum
from typing import Any


class BPMN:
    """A map: its nodes and its flows, in the order they were added."""

    class BPMNNode:
        def __init__(self, id: str = "", name: str = ""):
            self._id = id
            self._name = name

        def get_id(self) -> str:
            return self._id

        def get_name(self) -> str:
            return self._name

        def set_name(self, name: str) -> None:
            self._name = name

    class Event(BPMNNode):
        pass

    class StartEvent(Event):
        pass

    class EndEvent(Event):
        pass

    class Activity(BPMNNode):
        pass

    class Task(Activity):
        pass

    class Gateway(BPMNNode):
        class Direction(Enum):
            UNSPECIFIED = "Unspecified"
            DIVERGING = "Diverging"
            CONVERGING = "Converging"

        def __init__(self, id: str = "", name: str = "",
                     gateway_direction: "BPMN.Gateway.Direction | None" = None):
            super().__init__(id, name)
            self._direction = gateway_direction or BPMN.Gateway.Direction.UNSPECIFIED

        def get_gateway_direction(self) -> "BPMN.Gateway.Direction":
            return self._direction

    class ExclusiveGateway(Gateway):
        pass

    class Flow:
        def __init__(self, source: "BPMN.BPMNNode", target: "BPMN.BPMNNode",
                     id: str = "", name: str = ""):
            self._source = source
            self._target = target
            self._id = id
            self._name = name

        def get_id(self) -> str:
            return self._id

        def get_name(self) -> str:
            return self._name

        def get_source(self) -> "BPMN.BPMNNode":
            return self._source

        def get_target(self) -> "BPMN.BPMNNode":
            return self._target

    def __init__(self) -> None:
        self._nodes: list[BPMN.BPMNNode] = []
        self._flows: list[BPMN.Flow] = []

    def add_node(self, node: "BPMN.BPMNNode") -> "BPMN.BPMNNode":
        self._nodes.append(node)
        return node

    def add_flow(self, flow: "BPMN.Flow") -> "BPMN.Flow":
        self._flows.append(flow)
        return flow

    def get_nodes(self) -> list["BPMN.BPMNNode"]:
        return list(self._nodes)

    def get_flows(self) -> list["BPMN.Flow"]:
        return list(self._flows)


class Event(dict):
    """One step of a trace: its name (`concept:name`) and when it started."""


class Trace(list):
    """One transaction's steps, in order."""

    def __init__(self, events: Any = ()):
        super().__init__(events)
        self.attributes: dict[str, Any] = {}


class EventLog(list):
    """The transactions' traces."""
